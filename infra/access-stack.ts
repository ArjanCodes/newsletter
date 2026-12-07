import { CfnOutput, Stack, type StackProps } from "aws-cdk-lib";
import {
  AccountRootPrincipal,
  Effect,
  ManagedPolicy,
  OidcProviderNative,
  OpenIdConnectPrincipal,
  PolicyStatement,
  Role,
} from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

const GITHUB = "token.actions.githubusercontent.com";

// GitHub names the repository in its tokens by the ids of the owner and the
// repository, which stay the same when either is renamed. Only a workflow
// running on `main` gets the deploy role.
const DEPLOY_SUBJECT =
  "repo:ArjanCodes@79447507/newsletter@1484535134:ref:refs/heads/main";

/** Who may reach the account from outside it. Deployed once, not per stage. */
export class AccessStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);

    const github = new OidcProviderNative(this, "GitHub", {
      url: `https://${GITHUB}`,
      clientIds: ["sts.amazonaws.com"],
    });

    // The deploy from GitHub Actions: no stored keys. All it can do is take
    // the roles `cdk bootstrap` made, which do the deploying.
    const deploy = new Role(this, "Deploy", {
      assumedBy: new OpenIdConnectPrincipal(github, {
        StringEquals: {
          [`${GITHUB}:aud`]: "sts.amazonaws.com",
          [`${GITHUB}:sub`]: DEPLOY_SUBJECT,
        },
      }),
    });
    deploy.addToPolicy(
      new PolicyStatement({
        actions: ["sts:AssumeRole"],
        resources: [
          this.formatArn({
            service: "iam",
            region: "",
            resource: "role",
            resourceName: "cdk-hnb659fds-*",
          }),
        ],
      }),
    );

    // For agents and the CLI: look at everything, change nothing. It can't
    // read what is stored encrypted or in a bucket (secrets, backups).
    const readOnly = new Role(this, "ReadOnly", {
      assumedBy: new AccountRootPrincipal(),
      managedPolicies: [
        ManagedPolicy.fromAwsManagedPolicyName("ReadOnlyAccess"),
      ],
    });
    readOnly.addToPolicy(
      new PolicyStatement({
        effect: Effect.DENY,
        actions: ["kms:Decrypt", "s3:GetObject"],
        resources: ["*"],
      }),
    );

    new CfnOutput(this, "DeployRoleArn", { value: deploy.roleArn });
    new CfnOutput(this, "ReadOnlyRoleArn", { value: readOnly.roleArn });
  }
}
