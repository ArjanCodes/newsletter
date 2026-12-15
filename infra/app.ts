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
// The domain the emails come from, in both stages.
const emailDomain = "arjancodes.com";
new EmailStack(app, "email", {
  env,
  stackName: "newsletter-email",
  domain: emailDomain,
});

// Both stages live in the same account and on the same Atlas cluster, each
// with its own database, and send from the same domain, the development stage
// only to the SES mailbox simulator. Only production has its own domain. Both serve the
// website's pages; the development stage also its preview deploys and its
// local dev server.
//
// The www address, where the site answers: arjancodes.com redirects there, so
// the pages' calls come from this origin, and links to it skip the redirect.
const site = "https://www.arjancodes.com";
const stages = {
  dev: {
    databaseName: "newsletter_dev",
    site,
    previewOrigins: true,
    emailDomain,
    simulatorOnly: true,
  },
  prod: {
    databaseName: "newsletter",
    domainName: "newsletter.arjancodes.com",
    site,
    emailDomain,
  },
};
for (const [name, props] of Object.entries(stages)) {
  const stage = new Stage(app, name, { env, stageName: `newsletter-${name}` });
  new ApiStack(stage, "api", props);
}
