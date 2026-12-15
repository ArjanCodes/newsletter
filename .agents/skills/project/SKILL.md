---
name: project
description: What this project is and how it's built — its commands (install, checks, run, updates, audit), its security questions, how it deploys, and its gotchas. Read it with the guidelines skill before any work in this repo; the other skills point here for the project's own details.
---

# Newsletter

A backend-only newsletter and email marketing platform, controlled through
a REST API and an MCP server: TypeScript on Node.js, Hono and the MongoDB
driver, deployed with the AWS CDK to Lambda, SQS, EventBridge Scheduler
and SES, with the data in MongoDB Atlas, all in the EU. The code is in
`src/`, the infrastructure in `infra/`, the tests in `tests/`, the plan
and the design in `docs/`.

Where this file says something different from another skill, this file
wins. The rules of the AWS project the platform runs in are in the
`aws-project` skill: read it for any work that touches AWS.

## Setup

- Install the dependencies (also in a new worktree): `pnpm install`. It
  needs Node.js 26 (`.node-version`) and pnpm, in the version
  `packageManager` in `package.json` names. Where `pnpm` isn't on the
  PATH, `npx pnpm@<that version>` in its place does the same (but see the
  gotcha about the CDK).
- The dependency manifest: `package.json`, for the code and the
  infrastructure together. pnpm installs a release only once it is seven
  days old, and runs no install scripts (`pnpm-workspace.yaml`).
- **Worktrees in T3 Code** (its `t3_*` tools are there): move the thread
  into one with `t3_worktree_handoff` (`startFromOrigin: true`), so T3
  shows the change and runs its commands from the same folder. A worktree
  made with `git worktree add` is unknown to T3. `t3_worktree_status` says
  whether the thread has one. Link the issue you work on to the thread
  (`link_issue`).

## Checks

`pnpm verify` runs them all, and CI runs the same command:

- `pnpm lint`: Biome (format and lint; `pnpm format` fixes what it can)
  and knip (unused files, exports and dependencies).
- `pnpm typecheck`: `tsc`.
- `pnpm test`: Vitest, the tests in `tests/`.
- `pnpm synth`: the infrastructure synthesized for both stages, with the
  functions bundled. It needs no AWS credentials.

A change to the infrastructure also gets a `cdk diff` against what is
deployed (see the `aws-project` skill).

## Run

There is no local server: the functions run in Lambda.

- Locally, try a change through the integration tests: they run the API
  on a real MongoDB (see the gotcha about them).
- After the merge, the deploy puts it on the development stage first,
  then production. Try it there, with an API key the maintainer makes.
  The development stage sends only to the SES mailbox simulator; a test
  email to your own inbox goes through production's `POST /v1/test-email`
  (see "Real subscribers and production").

## Real subscribers and production

The list holds real people's addresses and their consent, and one wrong
send reaches 40,000 of them.

- **Never send to real addresses while developing or testing.** Use the SES
  mailbox simulator, from the development stage (it shares its AWS account,
  and so its SES reputation, with production), or your own address with
  `POST /v1/test-email`.
- **Never copy subscriber data out of production**: not into a test
  fixture, a log, an issue, a PR or a chat. Make up data for tests.
- **Production changes only through a merged PR** and the deploy that
  follows it (`.github/workflows/deploy.yml`, on every push to `main`). No
  changes by hand in the AWS console, with the CLI or in Atlas, except
  what `docs/roadmap.md` lists as the maintainer's own setup, and the API
  keys the maintainer makes.
- Reading production (logs, stats, resources) to find a problem is fine.
- **The repository is public.** The docs, comments, issues and PRs say how
  the system works, not how production is set up and protected in detail:
  no account numbers, names of resources or network access rules. Those
  stay with the maintainer.

## Upkeep

There are no automatic update PRs: the housekeeping full pass finds the
updates, and they're done by hand.

- What has a newer version: `pnpm outdated </dev/null` (`pnpm update`
  takes the patch and minor ones).
- pnpm itself: `packageManager` in `package.json`. Take the newest release
  that is seven days old (`npm view pnpm time`).
- Node.js: `.node-version`, `engines` in `package.json` and the runtime of
  the functions in `infra/` change together, and only once Lambda has the
  new version out of preview.
- The actions in `.github/workflows/` are pinned by commit:
  `gh api repos/<owner>/<action>/releases/latest --jq .tag_name`, and the
  commit of that tag with `gh api repos/<owner>/<action>/commits/<tag>
  --jq .sha`.
- The CDK's feature flags in `cdk.json`: `pnpm exec cdk flags
  --unstable=flags`. A flag can change what is deployed, so look at `cdk
  diff` before taking one.
- Known vulnerabilities: `pnpm audit --prod </dev/null`, and the
  Dependabot alerts (the maintainer turns them on in the repository's
  settings).
- **The bill:** is anything running in AWS that nothing uses, and does
  last month's cost still match "Estimated monthly cost" in
  `docs/design.md`? Say what differs.

## Security

Besides the usual places (housekeeping question 7):

- **Subscriber data** (addresses, consent, IP addresses, what someone
  clicked): can it reach a log, an error message, a test fixture or the
  answer of a public endpoint?
- **A public endpoint** (`/public/*`: forms, confirm, unsubscribe, the
  archive): can it tell a stranger whether an address is on the list, be
  used to flood someone with confirmation emails, or show an issue that
  isn't public?
- **Links in emails** (confirm, unsubscribe): is the token signed, good
  for one action for one subscriber, and does it expire where it should?
- **API keys and scopes:** stored as hashes, never logged, and is the
  `send` scope checked everywhere email goes out to the list?
- **Sending:** can a retry, a second tick or a queue message delivered
  twice send the same email twice? Can anything reach someone who
  unsubscribed, bounced or complained?
- **Text that ends up in an email or a page:** are a subscriber's fields
  escaped in HTML, and can a name or subject add an email header?
- **What an agent may do through MCP:** no more than its key's scopes,
  and a send still needs its confirmation?
- **Rights in AWS and Atlas:** is each role still no wider than what its
  function uses? Database users sign in through AWS IAM: none with a
  password.
- **Secrets and deploys:** the parameters in Parameter Store, and the
  secrets, roles and actions in `.github/workflows/`.

For the code quality questions, also ask: could something AWS or MongoDB
already does make the new code unnecessary? Is there a cloud resource, a
permission or an index that nothing uses any more? Is there a database
call per subscriber that could be one call for the batch, a query without
an index over a collection that grows, or a client made on every call
instead of once?

## Release

There are no versions or tags: every merge to `main` deploys, to the
development stage and then to production. The deploy checks that each
stage's `/health` answers.

## Roadmap and design

On top of "Tracking work in GitHub issues" in `guidelines`:

- The PR that finishes a roadmap item puts the details in the PR and in
  `docs/design.md`, the design note, not in the roadmap.
- **A decision from "Still to decide"** in the roadmap gets an entry in
  `docs/decisions.md`, leaves that list, and `docs/design.md` is brought in
  line with it, all in one PR.
- Change `docs/design.md` in the PR that changes how something works.

## Architecture

- `docs/design.md` is the design: the plan, how it works, the data model,
  the key flows, the API and MCP surface and the cost, including what
  isn't built yet. `docs/architecture.md` describes only what is built
  now; where the design note already says it, link to it rather than
  repeat it.
- The parts and where they live: `src/entrypoints/` (the Lambda
  handlers), `src/api/` (the Hono routes and the OpenAPI document),
  `src/services/` (the work), `src/domain/` (the types and their
  validation), `src/repo/` (the database), `infra/` (the CDK app and its
  stacks).
- The concepts, in the product's words: subscriber, category, consent
  log, suppression list, API key.
- Link `docs/architecture.md` from `README.md`, under "Development",
  beside the other docs.

## Gotchas

- **Run the CDK through pnpm** (`pnpm synth`, `pnpm exec cdk …`). To
  bundle a function the CDK calls `pnpm` itself, so `node_modules/.bin/cdk`
  fails with `spawnSync pnpm ENOENT` on a machine without pnpm on the PATH.
  `npx pnpm@<version> synth` fails there the same way. Put a two-line
  script named `pnpm` that runs `exec npx --yes pnpm@<version> "$@"` in a
  folder on the PATH, outside the repo.
- **Imports name the file with `.ts`** (`./db.ts`, not `./db.js` or
  `./db`). Node runs the TypeScript as it is. The type check accepts
  `.js` too, and Node then can't find the file.
- **`@aws-sdk/credential-providers` stays,** although nothing imports it.
  The MongoDB driver loads it for the sign-in with the function's AWS
  role, and that sign-in fails without it.
- **The integration tests need a real MongoDB,** which
  `mongodb-memory-server-core` downloads on the first run and starts once
  per run (`tests/setup/mongo.ts`). It is the `-core` package on purpose:
  the full one downloads in an install script, which pnpm refuses. A test
  file calls `useApi()` (`tests/integration/api.ts`) and gets the API on
  an empty database for each test, with only the category `newsletter`
  defined: adding a subscriber needs a category that exists, so post
  `newsletter(email)` from the same file.
- **`as(...scopes)` in a test makes a key named after its scopes,** so a
  second call with the same scopes in the same test fails with
  `name_taken`. Keep the first `call`, or set data up through the
  services (`defineForm(api.db(), …)`) in a `beforeEach`.
- **The API's dependencies are passed to `createApp`** (`Services`: the
  database, the email sender, the bot check, the website, the key that
  signs the links). The tests put
  in fakes: `useApi()` keeps the sent emails in `sent`, and its bot check
  passes for the token `human` only.
- **A value from a request in an aggregation pipeline goes in
  `$literal`.** Without it, MongoDB reads a string that starts with `$`
  as the name of a field: a tag named `$email` would become the
  subscriber's address.
- **A bundled function is CommonJS,** in a `.js` file. To run one from
  `cdk.out` by hand, copy it out of the repo as `.cjs` first: inside the
  repo Node reads `.js` as an ES module.
- **A parameter the stacks read must exist before the deploy.** The values
  read from Parameter Store at deploy time (`valueForStringParameter`,
  `valueForTypedListParameter`) are template parameters: without the
  parameter the stack fails to deploy, and `cdk diff` falls back to a
  template diff ("Could not create a change set"). The maintainer sets a
  new one by hand before the PR that reads it is merged.
- **Biome leaves Markdown alone** (`biome.json`). Its formatter would
  rewrite the tables in the docs and AWS's rules in the `aws-project`
  skill, which have to stay as AWS wrote them.
