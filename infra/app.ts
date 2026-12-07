import { App, Stage } from "aws-cdk-lib";
import { AccessStack } from "./access-stack.ts";
import { ApiStack } from "./api-stack.ts";
import { EmailStack } from "./email-stack.ts";

const app = new App();

// The account and the Region come from the credentials in use, so the repo
// names neither.
const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION,
};

new AccessStack(app, "access", { env, stackName: "newsletter-access" });
new EmailStack(app, "email", {
  env,
  stackName: "newsletter-email",
  domain: "arjancodes.com",
});

// Both stages live in the same account and on the same Atlas cluster, each
// with its own database.
const stages = { dev: "newsletter_dev", prod: "newsletter" };
for (const [name, databaseName] of Object.entries(stages)) {
  const stage = new Stage(app, name, { env, stageName: `newsletter-${name}` });
  new ApiStack(stage, "api", { databaseName });
}
