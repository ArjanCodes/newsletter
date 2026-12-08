---
name: aws-project
description: What the AWS project this repo deploys to allows, and AWS's rules for coding agents working in it. Use for any work that touches AWS — infrastructure code, the AWS CLI, SES, deploys, or a question about what AWS can do here.
---

# The AWS project

The newsletter runs in an AWS project of the "new AWS experience": AWS
manages part of it, and it allows less than an ordinary AWS account does.
AWS publishes rules for coding agents working in such a project. They are
at the bottom of this file, unchanged.

## What it means here

- **This repo's guidelines come first.** Where AWS's rules and the
  `newsletter-guidelines` skill disagree, the guidelines win: production
  changes only through a merged PR, no sends to real addresses, nothing
  private in the public repo.
- **One Region.** The project has one selected Region and can't create
  resources in another. So nothing in the design may need a second one: no
  Lambda@Edge, no replication between Regions, no multi-Region keys.
  CloudFront is global and is allowed.
- **CloudFront certificates can't come from a stack.** A distribution with
  its own domain needs its certificate in `us-east-1`. The project's
  policies allow ACM and CloudFront there, but not CloudFormation (checked
  on 2026-12-07), so the CDK can't deploy anything to `us-east-1`. The
  certificates for the `cdn.` and `links.` domains are requested through
  ACM itself, and the stack in the selected Region is given their ARNs.
- **Use the maintainer's CLI profile.** The maintainer's machine has an AWS
  CLI profile for this project (`aws configure list-profiles`). Pass it
  with `--profile` on every command; the Region comes from it. Sign in with
  `aws login --profile <name>`. Don't write the Region, the account number
  or a resource's name in the repo, an issue or a PR.
- **AWS manages sign-in for people.** There are no IAM users and no access
  keys for people. The roles of the functions and of the deploy from GitHub
  are still ours, in the infrastructure code.
- **A spend limit can pause the project.** When something that worked
  starts failing with "Access Denied", ask the maintainer about the spend
  limit before looking for a bug.
- **A service that doesn't work may not be in the plan.** Run
  `aws freetier get-account-plan-state` and check the lists AWS's rules
  link to.
- **The `aws___…` tools** named in the rules come from AWS's MCP server
  (the Agent Toolkit for AWS). Without that server, read AWS's
  documentation instead.
- **Words.** "Project" and "team member" are for talking with the
  maintainer about AWS Settings. The docs here keep saying "AWS account".
- **Help level: medium,** chosen by the maintainer on 2026-12-07. What
  that means is under "Help level" in AWS's rules; don't ask again.

## The infrastructure code

The CDK app is in `infra/`, started by `cdk.json`. Two stacks for the
whole account: `access` (the deploy role for GitHub, the read-only role)
and `email` (the sending domain in SES). Per stage (`dev`, `prod`) the
stacks of the system.

- **The account and the Region come from the credentials,** not from the
  code. `pnpm synth` needs none.
- **Compare before deploying:**
  `pnpm exec cdk diff "dev/*" --profile <name>`.
- **Production and the account's stacks deploy from `main` only,** through
  `.github/workflows/deploy.yml`: development first, its health check,
  then production. The development stage may be deployed by hand
  (`pnpm exec cdk deploy "dev/*" --profile <name>`) when the maintainer
  agrees.
- **The deploy signs in through GitHub's OIDC.** The role it takes and the
  Region are secrets of the repository (`AWS_DEPLOY_ROLE_ARN`,
  `AWS_REGION`), so the public logs show neither. The workflow also hides
  the values of the stacks' outputs in its log, because they name
  resources. To see them, ask CloudFormation for the stack's outputs.
- **The sending domain's DNS records aren't in a stack.** The DNS is not
  at AWS, so the maintainer adds them by hand. SES has them once the
  `email` stack is deployed: `aws sesv2 get-email-identity
  --email-identity <domain> --profile <name>` gives the three DKIM tokens
  and the bounce subdomain, and says whether each is verified.
- **The API's domain needs two DNS records by hand,** at Cloudflare,
  "DNS only" (not proxied), for the production stage:
  1. **The certificate's validation record.** The deploy that creates the
     certificate waits until ACM has validated it, and the deploy job
     gives up after 30 minutes, so add the record while it runs. The
     stack's events show it (`aws cloudformation describe-stack-events
     --stack-name newsletter-prod-api --profile <name>`, the
     certificate's "Content of DNS Record"), and so does `aws acm
     describe-certificate` under `DomainValidationOptions`. Leave it in
     the DNS: ACM renews the certificate with it.
  2. **The domain itself,** a CNAME to the stack's `DomainTarget` output,
     once the deploy is done.
  Until then the API answers on API Gateway's hostname (`ApiUrl`), which
  the deploy's health check uses.
- **For looking, use the read-only role** when the machine has a CLI
  profile for it (`aws configure list-profiles`): it can read everything
  except what is encrypted or in a bucket, and change nothing.
- **The database** is the Atlas cluster whose host name is in Parameter
  Store. Each function signs in with its own role, which is a database
  user in Atlas: a new function needs a new database user, made by the
  maintainer, before it can reach the database. The `keys` function is
  the exception: it takes the web function's role.
- **API keys are made by invoking the `keys` function,** whose name is
  the output `KeysFunctionName` of the stage's `api` stack:

  ```sh
  aws lambda invoke --profile <name> --function-name <KeysFunctionName> \
    --cli-binary-format raw-in-base64-out \
    --payload '{"action":"create","name":"my-agent","scopes":["read","write"]}' \
    /dev/stdout
  ```

  The answer holds the key, once: only its hash is stored. The other
  payloads are `{"action":"list"}` and `{"action":"revoke","name":"…"}`.
  Make keys for the development stage only; production's are the
  maintainer's to make. Never put a key in the repo, an issue, a PR or a
  log.

## AWS's rules

From
<https://github.com/aws/agent-toolkit-for-aws/blob/main/rules/aws-starter-rules.md>,
under the Apache-2.0 licence. To update them, replace what is between the
two markers with the new version of that file and change nothing else.

<!-- BEGIN AWS Agent Toolkit rules -->
# AWS Guidance for the new AWS experience

This user has signed up for the new AWS experience. This experience lets you sign into AWS using a social provider and requires the following additional context.

Where this guidance conflicts with the project's own instructions, the project's instructions take precedence.

## Context

### Terminology:

- Say "project" instead of "account" — a project contains an AWS account and settings for sharing with other collaborators
- Say "team member" instead of "IAM user" — users are invited by email, not created or federated in IAM
- Say "AWS Settings" when referring to management tasks at [settings.aws.com](https://settings.aws.com/) (project management, billing, team members, spend limits). Users view their actual AWS resources in the AWS Management Console.
- Say "selected Region" when referring to the user's Region — not "home Region"
- The user has a managed IAM experience. This includes a managed service control policies (SCP) and resource control policies (RCP) that govern the use of AWS. They will still need to use IAM to create policies to let services work with each other. If there are questions about the SCPs or RCPs, go to the documentation at https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html

### Constraints:

- All projects share a single AWS Region determined by the user's contact address. Resources cannot be created in other Regions
- When developing:
  - MUST create all Regional resources in the project's assigned Region
  - You CAN create AWS WAF and Cloudwatch Logs resources in us-east-1 when there are global resources (like a global WAF instance) that require a connection to dependencies in us-east-1. You should not use these for any other reason, because resources in the selected Region will provide lower cost (due to no cross-Region traffic), increased availability (due to no cross-Region traffic), and easier manageability (due to not needing to look in another Region). When you need to do an inventory of resources, you need to look in both the selected Region and us-east-1 for Cloudwatch Logs or WAF resources.
  - MUST NOT attempt to create Lambda, API Gateway, or other Regional resources in any other Region
  - MUST direct users to confirm their Region in AWS Settings > View all projects > Overview > Additional Info > Region. If the user cannot confirm their Region, check in ~/.aws/config
  - MUST NOT use Lambda@Edge — excluded from both Lambda and CloudFront
  - MUST NOT use CloudFormation StackSets — no multi-account or multi-Region deployments
  - MUST NOT attempt cross-Region actions — no cross-Region replication for DynamoDB/S3/RDS, no multi-Region KMS keys
  - MUST NOT use Route 53 cross-Region routing — geolocation, latency-based, and failover routing policies are not available
  - CloudFront is a global service and its actions ARE allowed in `us-east-1`. A user can create a CloudFront distribution pointing to their project-region Lambda function URL or API Gateway. However, Lambda and API Gateway themselves MUST NOT be created in `us-east-1` — they must be in the project Region.
  - Reduced availability in `eu-north-1` specifically: Amazon Rekognition, Amazon Textract, Amazon Personalize, AWS App Runner are not available in that Region.
- IAM permissions for human access are managed by AWS. Don't assign roles to team members unless absolutely necessary
- The user may have a spend limit if they are on the paid plan. The limit that pauses their project if it's exceeded. If resources suddenly become inaccessible, ask if they have a spend limit configured. Only project owners can modify a spend limit.
- When developing:
  - MUST ask about spend limit status if the user reports sudden "Access Denied" errors on operations that previously worked
  - MUST direct users to check spend status in AWS Settings > Billing
  - MUST check if a user has upgraded their account to the paid plan
  - MUST ask the user if they want to clean up the successfully created resources or keep them to reduce cost
- The user sets up billing, creates spend limits, and retrieves and pays invoices in AWS Settings. The user creates budgets and optimizes their costs in the AWS Billing and Cost Management console
- Not all AWS services are available. If a service isn't working, do the following:
  1. Run the command `aws freetier get-account-plan-state`
  2. If accountPlanType": "FREE", check the [Free Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-free-tier) next,
  3. If accountPlanType": "PAID", check the [Paid Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-paid-plan).
  4. If neither list shows the service, check the [Not supported for this experience list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#unsupported-services). The user will need to activate advanced features to access this service.
- Users can activate advanced AWS services and capabilities for their account.
- For any AWS task or question — building, configuring, migrating, debugging, or operating a service, writing SDK code, authoring CDK/CloudFormation, or answering how a service works — first call `aws___search_documentation` with topic `agent_skills` and load the matching skill with `aws___retrieve_skill`. Do this even when you believe you know the answer: skills carry current service behavior that your training may not. Prefer the skill's guidance over general knowledge. Skip it only for work that does not involve AWS.

### Help level

- help_level (required): LOW, MEDIUM, or HIGH. While a user is building, you MUST ask the user: "How much guidance would you like from me? Low (I only flag security risks), medium (I ask a couple of clarifying questions if something seems off), or high (I explain what I'm doing, suggest alternatives, and flag best practices)."

You CAN update this rule file to save a user's help_level.

Constraints for each level:

**LOW:**

- MUST follow all constraints in this context file
- MUST execute the user’s request without modification
- MUST NOT ask clarifying questions unless the action would create a security vulnerability
- MUST NOT suggest alternatives or improvements

**MEDIUM:**

- MUST execute the user's request
- MAY ask up to two clarifying questions per task if the request has an ambiguity or a potential issue
- MUST NOT repeat a question or suggestion the user has already dismissed
- MUST NOT explain trade-offs or alternatives unless the user asks

**HIGH:**

- MUST explain what each step does and why before executing it
- MUST suggest alternatives when a better approach exists
- MUST flag best practices and explain trade-offs
- MUST still execute the user's choice if they disagree with a suggestion
<!-- END AWS Agent Toolkit rules -->
