import { join } from "node:path";
import { CfnOutput, Duration, Fn, Stack, type StackProps } from "aws-cdk-lib";
import { DomainName, HttpApi, HttpStage } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import {
  Certificate,
  CertificateValidation,
} from "aws-cdk-lib/aws-certificatemanager";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Architecture, LoggingFormat, Runtime } from "aws-cdk-lib/aws-lambda";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { StringListParameter, StringParameter } from "aws-cdk-lib/aws-ssm";
import type { Construct } from "constructs";

// The host name of the Atlas cluster. The maintainer sets it once, by hand;
// CloudFormation reads it at every deploy, so it never appears in the repo.
const ATLAS_HOST_PARAMETER = "/newsletter/atlas-host";
// The secret of the Turnstile widget on the website's forms, a SecureString
// the maintainer sets by hand. The function reads it when it first needs it.
const TURNSTILE_SECRET_PARAMETER = "/newsletter/turnstile-secret";
// The secret that signs the unsubscribe and preferences links, a SecureString
// the maintainer sets by hand. A new value makes every link in a sent email
// stop working, so it is set once.
const LINK_KEY_PARAMETER = "/newsletter/link-key";
// The end of the address of the website's preview deploys, a String the
// maintainer sets by hand: the development stage lets their pages call it.
const PREVIEW_ORIGIN_SUFFIX_PARAMETER = "/newsletter/preview-origin-suffix";
// The addresses the development stage may email besides the SES mailbox
// simulator, a StringList the maintainer sets by hand: they are people's own
// addresses, so they stay out of the repo.
const TEST_RECIPIENTS_PARAMETER = "/newsletter/test-recipients";
// Every address of the SES mailbox simulator, which delivers to nobody.
const MAILBOX_SIMULATOR = "*@simulator.amazonses.com";

interface ApiStackProps extends StackProps {
  /** The stage's database on the cluster. */
  databaseName: string;
  /**
   * The API's own domain. Without one, the API answers on API Gateway's
   * hostname only.
   */
  domainName?: string;
  /**
   * The website whose pages call this stage: the subscriber pages are on it,
   * and only it may call /public from a browser.
   */
  site: string;
  /**
   * Whether the pages of the website's preview deploys, and of its local dev
   * server, may call /public too. Never in production.
   */
  previewOrigins?: boolean;
  /** The domain SES sends from, an identity of the account (`EmailStack`). */
  emailDomain: string;
  /**
   * Whether the stage may email only the mailbox simulator and the test
   * addresses. Its role allows nothing else, so no mistake in the code can
   * reach the list.
   */
  testRecipientsOnly?: boolean;
}

/** The HTTP API and the one function behind it. */
export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const atlasHost = StringParameter.valueForStringParameter(
      this,
      ATLAS_HOST_PARAMETER,
    );

    // Both functions run the same way and reach the same database.
    const shared = {
      runtime: Runtime.NODEJS_26_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.seconds(15),
      loggingFormat: LoggingFormat.JSON,
      environment: {
        // No password: a function signs in to Atlas with its AWS role.
        MONGODB_URI: `mongodb+srv://${atlasHost}/?authSource=%24external&authMechanism=MONGODB-AWS`,
        MONGODB_DB: props.databaseName,
      },
      // Bundle the AWS SDK too, instead of counting on the copy in the runtime.
      bundling: { externalModules: [] },
    };
    const entrypoint = (name: string) =>
      join(import.meta.dirname, `../src/entrypoints/${name}.ts`);
    const logs = (id: string) =>
      new LogGroup(this, id, { retention: RetentionDays.ONE_MONTH });

    const web = new NodejsFunction(this, "Web", {
      ...shared,
      environment: {
        ...shared.environment,
        SITE_URL: props.site,
        TURNSTILE_SECRET_PARAMETER,
        LINK_KEY_PARAMETER,
        EMAIL_FROM: `ArjanCodes <arjan@${props.emailDomain}>`,
        EMAIL_REPLY_TO: `support@${props.emailDomain}`,
        ...(props.previewOrigins && {
          PREVIEW_ORIGIN_SUFFIX: StringParameter.valueForStringParameter(
            this,
            PREVIEW_ORIGIN_SUFFIX_PARAMETER,
          ),
        }),
      },
      entry: entrypoint("web"),
      logGroup: logs("WebLogs"),
    });
    StringParameter.fromSecureStringParameterAttributes(this, "Turnstile", {
      parameterName: TURNSTILE_SECRET_PARAMETER,
    }).grantRead(web);
    StringParameter.fromSecureStringParameterAttributes(this, "LinkKey", {
      parameterName: LINK_KEY_PARAMETER,
    }).grantRead(web);
    web.addToRolePolicy(this.sendEmail(props));

    // Makes and revokes API keys. Nothing routes to it: it is invoked with
    // AWS credentials. It takes the web function's role, which is the
    // stage's database user already.
    const keys = new NodejsFunction(this, "Keys", {
      ...shared,
      entry: entrypoint("keys"),
      logGroup: logs("KeysLogs"),
      role: web.role,
    });

    const api = new HttpApi(this, "Api", {
      defaultIntegration: new HttpLambdaIntegration("Web", web),
      createDefaultStage: false,
    });
    const domain = props.domainName && this.domain(props.domainName);
    const stage = new HttpStage(this, "Stage", {
      httpApi: api,
      ...(domain && { domainMapping: { domainName: domain } }),
      autoDeploy: true,
      // A ceiling for the whole API, so a flood can't run up the bill or the
      // database's connections.
      throttle: { rateLimit: 50, burstLimit: 100 },
      // No access log: some paths and queries hold a subscriber's address.
    });

    new CfnOutput(this, "ApiUrl", { value: stage.url });
    // The domain's DNS record is a CNAME to this hostname.
    if (domain)
      new CfnOutput(this, "DomainTarget", { value: domain.regionalDomainName });
    new CfnOutput(this, "KeysFunctionName", { value: keys.functionName });
    // The Atlas database user of this stage is this role.
    if (web.role)
      new CfnOutput(this, "WebRoleArn", { value: web.role.roleArn });
  }

  /**
   * Sending email from the domain. In a stage with test recipients only,
   * every recipient of an email must be one of them: SES checks the To, Cc
   * and Bcc addresses against the role's policy.
   */
  private sendEmail({
    emailDomain,
    testRecipientsOnly,
  }: ApiStackProps): PolicyStatement {
    return new PolicyStatement({
      actions: ["ses:SendEmail"],
      resources: [
        this.formatArn({
          service: "ses",
          resource: "identity",
          resourceName: emailDomain,
        }),
      ],
      ...(testRecipientsOnly && {
        conditions: {
          // The simulator and the parameter's list, as one list.
          "ForAllValues:StringLike": {
            "ses:Recipients": Fn.split(
              ",",
              Fn.join(",", [
                MAILBOX_SIMULATOR,
                Fn.join(
                  ",",
                  StringListParameter.valueForTypedListParameter(
                    this,
                    TEST_RECIPIENTS_PARAMETER,
                  ),
                ),
              ]),
            ),
          },
        },
      }),
    });
  }

  /**
   * A domain for the API, with a free public certificate that renews itself.
   * The DNS is at Cloudflare, so its records are added by hand: the deploy
   * waits until the certificate's validation record is in place.
   */
  private domain(name: string): DomainName {
    const certificate = new Certificate(this, "Certificate", {
      domainName: name,
      validation: CertificateValidation.fromDns(),
    });
    return new DomainName(this, "Domain", { domainName: name, certificate });
  }
}
