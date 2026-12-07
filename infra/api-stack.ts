import { join } from "node:path";
import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import { HttpApi, HttpStage } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Architecture, LoggingFormat, Runtime } from "aws-cdk-lib/aws-lambda";
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import type { Construct } from "constructs";

// The host name of the Atlas cluster. The maintainer sets it once, by hand;
// CloudFormation reads it at every deploy, so it never appears in the repo.
const ATLAS_HOST_PARAMETER = "/newsletter/atlas-host";

interface ApiStackProps extends StackProps {
  /** The stage's database on the cluster. */
  databaseName: string;
}

/** The HTTP API and the one function behind it. */
export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const atlasHost = StringParameter.valueForStringParameter(
      this,
      ATLAS_HOST_PARAMETER,
    );

    const web = new NodejsFunction(this, "Web", {
      entry: join(import.meta.dirname, "../src/entrypoints/web.ts"),
      runtime: Runtime.NODEJS_26_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.seconds(15),
      loggingFormat: LoggingFormat.JSON,
      logGroup: new LogGroup(this, "WebLogs", {
        retention: RetentionDays.ONE_MONTH,
      }),
      environment: {
        // No password: the function signs in to Atlas with its own role.
        MONGODB_URI: `mongodb+srv://${atlasHost}/?authSource=%24external&authMechanism=MONGODB-AWS`,
        MONGODB_DB: props.databaseName,
      },
      // Bundle the AWS SDK too, instead of counting on the copy in the runtime.
      bundling: { externalModules: [] },
    });

    const api = new HttpApi(this, "Api", {
      defaultIntegration: new HttpLambdaIntegration("Web", web),
      createDefaultStage: false,
    });
    const stage = new HttpStage(this, "Stage", {
      httpApi: api,
      autoDeploy: true,
      // A ceiling for the whole API, so a flood can't run up the bill or the
      // database's connections.
      throttle: { rateLimit: 50, burstLimit: 100 },
    });

    new CfnOutput(this, "ApiUrl", { value: stage.url });
    // The Atlas database user of this stage is this role.
    if (web.role)
      new CfnOutput(this, "WebRoleArn", { value: web.role.roleArn });
  }
}
