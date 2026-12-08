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
// with its own database. Only production has its own domain. The development
// stage gets the website's preview deploy once there is one.
const site = "https://arjancodes.com";
const stages = {
  dev: { databaseName: "newsletter_dev", site },
  prod: {
    databaseName: "newsletter",
    domainName: "newsletter.arjancodes.com",
    site,
  },
};
for (const [name, props] of Object.entries(stages)) {
  const stage = new Stage(app, name, { env, stageName: `newsletter-${name}` });
  new ApiStack(stage, "api", props);
}
