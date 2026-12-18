# Design

How the newsletter platform works: a backend-only newsletter and email
marketing system, controlled through a REST API and an MCP server. It
replaces Kajabi's email features for ArjanCodes first. Everything runs on
AWS in the EU, with the data in MongoDB Atlas, also in the EU. The cluster
is on Google Cloud for now and moves to AWS, into the Region of the
deployment, later
([decisions.md](decisions.md#2026-12-07-the-existing-atlas-cluster-for-now-on-google-cloud)).

This is the design as planned on 2026-12-05. Built so far: the
infrastructure app with its two stages, CI and the deploy, and an API with
subscribers, the consent log, the suppression list and the categories of
email behind API keys, the signup forms with their confirmation email,
sent through SES, the signed unsubscribe and preferences links, with
their pages on the website, and transactional email through the API.
Change this file in the PR that changes how something works. The order of the
work is in [roadmap.md](roadmap.md), and the choices behind it in
[decisions.md](decisions.md).

## Goals and non-goals

**v1 goals**

- One subscriber list (~40k) with tags, custom fields and a full consent record
- Double opt-in forms, signed unsubscribe links and RFC 8058 one-click unsubscribe
- Categories of email, defined by the maintainer, that people can unsubscribe from one at a time
- Transactional email: the platform's own (confirmation, preferences, erasure) and that of other ArjanCodes apps, through the API
- Broadcasts written in Markdown, with test sends, scheduled sending and cancel/pause
- Sequences (drip emails) with enrollment triggered by tags, forms or inbound events
- Bounce/complaint handling and a suppression list
- Click tracking per person and opens as totals only, plus per-issue and per-link stats
- A count of every email sent, with its deliveries, opens and clicks, split by kind, category and label (an app or a campaign)
- Image assets on our own CDN domain
- Public archive of sent issues for the Astro site, plus RSS
- An MCP server so an agent can run the newsletter end to end
- Import from Kajabi with tags and consent dates

**Non-goals for v1**

- Multi-tenancy. Eggflame gets its own deployment of the same code in its own AWS account and its own database, not a tenant column.
- A visual editor or dashboard UI. The API, the MCP server and Claude are the UI.
- A/B testing, advanced segment builders, dedicated IPs.

## Architecture

```
                 Astro site (Cloudflare)          Claude / agents
                     │  GET /public/*                │ MCP (HTTP)
  Signup forms ──────┤  POST /public/subscribe       │
                     ▼                               ▼
              API Gateway (HTTP API)   newsletter. domain
                     │
                     ▼
            ┌─────────────────┐  one "web" Lambda: /v1/* REST, /mcp, /public/*
            │   web Lambda    │  kept warm by the minute tick (free)
            └────────┬────────┘
                     │  service layer (shared TypeScript code)
   EventBridge       ▼
   Scheduler ──► start-broadcast Lambda ──► SQS send-queue ──► sender Lambda ──► SES v2
   (one-time,                                     ▲             (max concurrency      │
    per broadcast)                                │              sized to SES rate)   │
   EventBridge                                    │                                   │
   Scheduler ──► tick Lambda (every minute) ──────┘                                   │
   (rate 1 min)  · due sequence steps                                                 │
                 · overdue broadcasts (safety net)                                    │
                                                                                      ▼
   SES config set events (delivery, bounce, complaint, open, click) ──► EventBridge ──► SQS ──► events Lambda

   Lambdas (no VPC) ──TLS + AWS IAM auth──► MongoDB Atlas (EU; on AWS in the same Region later)

   S3 (assets, private) ◄── CloudFront (cdn. domain)
   SES click/open tracking ◄── CloudFront (links. domain, HTTPS)
```

### Components

| Component | Choice | Notes |
|---|---|---|
| Language | TypeScript on Node.js 26 | Hono for HTTP with zod for validation, the official MCP TypeScript SDK for the MCP server, the official `mongodb` driver. See "The Node.js setup" below. |
| IaC | AWS CDK (TypeScript) | One app, stages for `dev` and `prod` in the same AWS account. Functions bundled with esbuild, running on arm64. |
| API | API Gateway HTTP API + one Lambda | Hono's AWS Lambda adapter. The minute tick pings the web Lambda, which keeps one instance warm at no cost. Provisioned concurrency (~€10/mo) is the upgrade if cold starts still show up. |
| MCP | Same Lambda, route `/mcp` | Streamable HTTP in stateless JSON-response mode. Tools call the service layer directly, not the REST API. |
| Scheduling | EventBridge Scheduler | One-time `at()` schedule per broadcast (auto-deletes after it runs). Reschedule = update, cancel = delete. A 1-minute tick handles sequences and picks up any broadcast whose schedule was missed. |
| Fan-out | SQS standard queue + sender Lambda | Event source mapping `MaximumConcurrency` keeps us under the SES send rate. DLQ with alarm. |
| Sending | SES v2 `SendEmail`, one call per recipient | Lets us set per-recipient `List-Unsubscribe` headers and keeps idempotency simple. At 50/s a 40k send takes ~14 min. |
| Sending domain | One SES identity for the account | Emails come from `arjan@arjancodes.com`, with replies to `support@arjancodes.com`. They are signed with DKIM. Bounces return to the `mail.` subdomain, so SPF passes in the domain's name too and the domain's own SPF record isn't touched. Both stages send with it. The DNS records are added by hand. |
| Service domains | Subdomains of arjancodes.com, in production only | `newsletter.` for the API and MCP, which serves no pages (its root redirects to the website); `cdn.` for images; `links.` for tracked links. The development stage uses API Gateway's and CloudFront's own hostnames and SES's default tracking domain. Free public ACM certificates: the API's in the Region of the deployment, from the stack; those of `cdn.` and `links.` in `us-east-1`, where CloudFront takes them from, requested by hand. The DNS is at Cloudflare, records added by hand and not proxied. |
| SES events | Configuration set → EventBridge → SQS → Lambda | No public webhook to secure. |
| Database | Existing Atlas cluster (EU) | On Google Cloud for now; it moves to AWS, into the Region of the deployment, when it goes to M10 with full backups. Works on any tier. Auth with MONGODB-AWS (IAM), so there are no DB passwords. One database per stage: `newsletter` and `newsletter_dev`. |
| Assets | S3 + CloudFront with OAC | Content-hash keys, `Cache-Control: immutable`, never overwritten or deleted. Images are resized with `sharp`, whose native binary has to be bundled for Lambda's Linux. |
| Secrets | SSM Parameter Store (SecureString, free) | Cloudflare API token, Turnstile secret, the key that signs the unsubscribe and preferences links. |
| Network | No VPC | Lambdas have internet access by default, so there's no NAT gateway and no VPC endpoints to pay for. |

### The Node.js setup

- **ES modules** (`"type": "module"`), and a `tsconfig` for Node: `module: nodenext`, a target that matches the Lambda runtime, `strict` with `verbatimModuleSyntax`, `erasableSyntaxOnly` and `noUncheckedIndexedAccess`.
- **Node runs the TypeScript itself** for scripts, local runs and the CDK app, and reads env files with `--env-file`. There is no `tsx` and no `dotenv`.
- **Dates and time zones with `Temporal`:** send times, send windows and the delays between steps. No date library.
- **The standard library before a dependency:** `structuredClone`, `fetch`, `node:crypto`.
- **One zod schema per input.** The same schema checks the request, appears in the OpenAPI document (`@hono/zod-openapi`) and is the input of the MCP tool.
- **Tools:** pnpm (a new release is installed only after seven days), Biome, knip and Vitest, behind one `verify` command.

### Network and access (lowest-cost setup)

- Lambdas run outside a VPC, which is what keeps the cost down.
- They sign in to Atlas with AWS IAM (MONGODB-AWS) over TLS: each Lambda signs in with its own execution role and short-lived credentials. There is no database password that can leak. Atlas offers this on every tier and checks the role with AWS itself, wherever the cluster runs.
- While the cluster is on Google Cloud, that connection crosses from one cloud to the other over the internet, so a query takes a little longer than it will from the same Region.
- The cluster's host name is not in the repo. The maintainer puts it in Parameter Store, and the infrastructure reads it at every deploy: moving the cluster is a new value and a deploy.
- Atlas database users map to IAM roles with least privilege on the `newsletter` database only. The `web` role can't drop collections, and the read-only public endpoints use a role that only reads `broadcasts`.
- **Upgrade path:** move the Lambdas into a VPC with PrivateLink (needs Atlas M10+) and a NAT. This is a change in the CDK network stack only, about €50/mo extra. Application code doesn't change.
- **One AWS account, two stages.** `dev` and `prod` share the account, and with it the sending domain and the SES sending limits and reputation. They share the Atlas cluster too, each with its own database and its own database users. The `dev` stage can send only to the SES mailbox simulator, so a mistake there can't reach anyone. Its role's permission to send has a condition on `ses:Recipients`, so SES itself refuses any other address; the code doesn't check. A test email to a real inbox goes through production's `POST /v1/test-email`.
- API auth: API keys, stored as SHA-256 hashes in Mongo with scopes (`read`, `write`, `send`). The same keys work as bearer tokens for MCP. "send" is a separate scope so an agent can draft without being able to send to 40k people.
  - **Each scope stands alone.** Under `/v1`, reading (`GET`) needs `read` and every other method needs `write`; `write` doesn't include `read`, so a key for a checkout can add people without being able to read the list. The rule is applied to the whole of `/v1` in one place, so a new route is never open by mistake.
  - **Transactional email has its own scope,** `transactional`, which `POST /v1/transactional` needs in place of `write`, and which opens nothing else: an app that sends receipts gets a key with that scope only.
  - **Keys are not made over HTTP.** A second function, `keys`, makes, lists and revokes them. Nothing routes to it: it is invoked with AWS credentials. It answers with a new key once, and stores only the hash. It runs with the web function's role, so it needs no database user of its own.

## Data model (MongoDB)

| Collection | Key fields | Indexes |
|---|---|---|
| `subscribers` | `email` (lowercased), `status` (active / unsubscribed / bounced / complained), `tags[]`, `categories[]` (the slugs of the categories they get), `fields{}`, `consent{source}` (`form:{slug}` for a signup through a form), `created_at`, `last_engaged_at`, `erase_at` (while unsubscribed) | unique `email`; `{status, tags}`; `{status, categories}`; TTL on `erase_at` |
| `consent_log` | append-only: `subscriber_id`, `action` (subscribe, unsubscribe, import, resubscribe, join, leave, erase), `at`, `categories[]` (agreed to, joined or left), `erase_at` (unsubscribe), `text` (the consent text shown, for a signup through a form), `meta` (who or what made the change, such as the key or the form, never personal data) | `{subscriber_id, at}` |
| `categories` | `_id` (the slug, for example `newsletter`), `name`, `description` | |
| `suppressions` | `_id` (the SHA-256 of the address: the address itself isn't kept), `reason`, `at`. Covers addresses that aren't subscribers too. | |
| `forms` | `_id` (the slug), `name`, `categories[]` (what a signup agrees to), `tags[]` (added on confirmation), `consent_text` (shown below the form) | |
| `signups` | a signup waiting for its confirmation: `token` (the SHA-256 of the link's token), `email`, `form`, and the form's `categories[]`, `tags[]` and `text` at the time, `created_at`, `expires_at` (7 days) | unique `token`; unique `{email, form}`; TTL on `expires_at` |
| `broadcasts` | `category`, `subject`, `preheader`, `body_md`, `audience{include_tags, exclude_tags}`, `status` (draft / scheduled / sending / sent / cancelled), `send_at` (UTC), `schedule_arn`, `public`, `slug`, `published_at`, `label`, `stats{}` | `{status, send_at}`; unique `slug` (sparse) |
| `sequences` | `category`, `label`, `name`, `steps[]{delay, subject, body_md}`, `exit_on_tags[]`, `send_window` | |
| `enrollments` | `subscriber_id`, `sequence_id`, `step`, `next_step_at`, `status` | unique `{subscriber_id, sequence_id}`; `{status, next_step_at}` |
| `automations` | `trigger{type: tag_added / form_submitted / event, value}`, `actions[]` | |
| `sends` | `kind` (broadcast/sequence/transactional), `ref_id` (for a transactional email, the caller's idempotency key), `api_key` (the name of the key that sent a transactional email), `request_hash` (the SHA-256 of a transactional request, to tell a retry from a reused key), `step`, `subscriber_id` (empty when the recipient isn't a subscriber), `to_hash` (the SHA-256 of the address, for transactional email), `category`, `label`, `status` (queued / sending / sent / failed / skipped), `ses_message_id`, `sent_at` | unique `{api_key, ref_id}` for transactional email; unique `{ref_id, step, subscriber_id}`; `ses_message_id` |
| `send_stats` | `_id{day, kind, category, label}`, `sent`, `delivered`, `bounced`, `complained`, `opened`, `clicked` | |
| `events` | `ses_message_id`, `send_id`, `type`, `link_url`, `at`, `bot_suspected` | `{send_id}`; TTL on `at` (e.g. 13 months) |
| `assets` | `sha256`, `url`, `width`, `height`, `alt` | unique `sha256` |
| `api_keys` | `_id` (the SHA-256 of the key), `name`, `scopes[]`, `created_at`, `last_used_at` | unique `name` |

Stats are rolled up into `broadcasts.stats` by the events Lambda (counters with `$inc`), so raw events can expire. The same Lambda counts every email in `send_stats` too, once per day, kind, category and label (`$inc` with an upsert), with the category and label taken from its `sends` doc. Those counters hold no personal data and never expire.

- **A label says where an email comes from:** an app (`b2b-portal`) or a campaign (`black-friday-2026`). It is free text, one per email, set on a broadcast, a sequence or a transactional call, and needs no setting up. Unlike a category, nobody subscribes to it or leaves it.
- **Categories are the kinds of email** (the newsletter, marketing emails, product emails), defined by the maintainer. Every broadcast and sequence belongs to one, and goes only to the active subscribers who get it. Someone is added with the categories they agreed to, at least one, and joining or leaving one is a change of consent. The status is the switch for everything: unsubscribing from everything sets it to `unsubscribed` and leaves the categories as they were, for when the person comes back.
- **Unsubscribers are erased after 12 months.** Unsubscribing sets `erase_at`, which the unsubscribe entry in the consent log records too, and subscribing again clears it. A TTL index on `erase_at` lets MongoDB delete the subscriber when it passes. That is a plain delete: the address doesn't go on the suppression list, so the person can sign up again with a new consent, and those who bounced or complained are on that list already.
- **A change of consent and its log entry are one transaction:** adding someone, a change of status and an erasure are written together with their entry in `consent_log`, or not at all.
- **The functions create the indexes,** when an instance starts. The health check waits for them, so a deploy whose indexes can't be made fails at its health check, before production.

## Key flows

**Subscribe (form)**
`POST /public/subscribe/{form}` → honeypot + Cloudflare Turnstile check + API Gateway rate limit → a `signups` doc with the form's categories, tags and consent text, and a random token stored as its hash → confirmation email linking to the confirm page on the website, with the token after `#` → the page posts the token to `POST /public/confirm` → in one transaction: the signup is used up, the person is added as `active` or, if they are on the list, made active again with the form's categories and tags added to theirs, and the consent log records the form and the text they saw → later, automations run (e.g. enroll in the welcome sequence).

- **A confirmation email SES refuses** takes its signup with it, so trying again sends at once instead of waiting out the five minutes between emails.
- **Nothing changes before the confirmation.** A signup isn't a subscriber, so someone can't be signed up by somebody else, and a signup nobody confirms is deleted by MongoDB after 7 days, with its address.
- **The answer is always `202`,** whether the address is new, on the list or suppressed. A suppressed address gets no email, and neither does a second signup for the same form within 5 minutes; a later one replaces the first and its link.
- **The consent text belongs to the form,** here: the website reads it from `GET /public/forms/{form}` and shows it below the form, and the signup keeps the text at the time, so a change to the form doesn't change what someone agreed to. Signing up for the newsletter or for a lead magnet brings the newsletter and marketing emails.

**Unsubscribe and preferences**
The confirm, unsubscribe and preferences pages are on the website (www.arjancodes.com), built in its repository; the API serves no pages. A link carries its token after `#`, so it never reaches a server's logs, and the page sends it to the API in the request body or a header, never in the URL, with `Referrer-Policy: no-referrer`. Opening a page changes nothing: the page makes the change with a POST, so a mail filter that opens every link can't confirm or unsubscribe anyone. The API takes these calls from the website's origin only (CORS), set per stage: `https://www.arjancodes.com` for production (the address the site answers on: arjancodes.com redirects there, and a call from a page carries the `www` origin). The development stage takes them from the same origin, from every preview deploy of the website at Cloudflare Pages (`https://<name>.<ending>`, where the ending of the project's preview addresses is a parameter the maintainer sets by hand, so it isn't in the repo) and from the website's local dev server (`http://localhost:4321`). A preview's pages call the development API, never production.

Every email has two signed links. The unsubscribe link (to the unsubscribe page on the website, which posts the token to `POST /public/unsubscribe`) leaves the category the email belongs to, and so do the headers `List-Unsubscribe: <https://newsletter.arjancodes.com/public/u/{token}>, <mailto:…>` plus `List-Unsubscribe-Post: List-Unsubscribe=One-Click`: a POST to that URL, which is on the API, leaves the category immediately with no page. "Manage your preferences" opens a page that reads every category, on or off, from `GET /public/preferences` and saves the ones chosen with `PUT /public/preferences`, the token in the `Link-Token` header; its "Delete my data" button posts the token to `POST /public/erase`. Each change writes to the consent log, with the link it came through in `meta`.

- **A token is for one subscriber and one purpose:** leaving one category (`u.{id}.{category}.{signature}`), or the preferences page (`p.{id}.{signature}`), which can change every category and erase. One kind doesn't work as the other.
- **Signed, not stored:** an HMAC-SHA256 with a key from Parameter Store, over the token and the subscriber's address, which the token doesn't hold. A link stops working when the subscriber is erased or changes their address, and a forged or altered one is refused the same way as one that stopped working. A new key stops every link already sent, so it is set once.
- **No end date,** because an unsubscribe link in an old email must still work.
- **No categories left is unsubscribing from everything:** leaving the last one, or choosing none on the page, sets the status to `unsubscribed` and starts the 12 months before erasure; the categories stay as they were, as when someone unsubscribes through the API. A link used again changes nothing.
- **Choosing categories while unsubscribed is subscribing again,** with those, without a new confirmation: the link proves the person reads the address. Someone who bounced or complained, or whose address is suppressed, can't.
- **The links of an email** come from `linksFor` in the code that sends it, and from `POST /v1/subscribers/{id}/links` (the `write` scope), so the website's pages can be built and tried before sending exists.

**Transactional email**
The emails someone gets because of something they did: the platform's own (the confirmation email, and the ones that confirm a change of preferences or an erasure) and those of other apps (receipts, course access, sign-in links). Another app calls `POST /v1/transactional {to, subject, text, html?, reply_to?, label, idempotency_key}` with a `transactional` key → the address is checked against the suppression list (`suppressed` if it's on it) → a `sends` doc with `kind: transactional` and status `sending`, unique on the API key and the idempotency key → SES, sent at once rather than through the queue → the doc is marked `sent` with SES's message ID, and the answer is `{id, sent_at}`. A transactional email belongs to no category: it carries no unsubscribe link and no `List-Unsubscribe` header, and goes out with its own SES configuration set, so its bounces and complaints are counted apart from the broadcasts'. It has no open or click tracking, so its links arrive as written, which a sign-in link needs. It still counts in the send statistics, by its label: sent, delivered, bounced and complained. The address itself isn't kept, only its hash. Templates stored here, in Markdown with variables, come after the renderer.

- **A retry sends nothing twice.** A second call with the same idempotency key answers as the first did, without sending. With a different email (the request's hash differs) it is refused as `key_reused`, and while the first is still sending as `in_progress`. Each API key has idempotency keys of its own, so two apps can't collide.
- **An email SES refuses leaves no trace,** so a retry sends it. A function that stops between SES and the database leaves its doc in `sending`: whether the email went out is unknown, and the caller decides whether to send again with a new key.
- **Every email is tagged** in SES with its kind (`transactional`) and its label, for the send statistics. The platform's own have the labels `signup`, `preferences`, `erasure` and `test-email`.
- **The platform's confirmations:** a change on the preferences page that changes something, and an erasure through "Delete my data", each send an email that says what happened. The change stands if its email fails: the failure is logged, without the address. An erasure is confirmed only to an address that was active or unsubscribed and not suppressed, asked before the erasure suppresses it; the address is used once more, for that email, and kept nowhere. An unsubscribe link sends no email: its page says it is done.

**Broadcast**
1. Draft through API/MCP, render a preview, send a test to yourself.
2. `schedule(send_at)` → status `scheduled`, create the one-time EventBridge schedule.
3. At `send_at`: `start-broadcast` claims it atomically (`scheduled → sending`), resolves the audience, removes suppressions, inserts `sends` docs in bulk (`queued`), and puts send IDs on SQS in batches of 10.
4. Sender: claims each send (`queued → sending`), checks the broadcast isn't cancelled, renders with personalization and the unsubscribe token, calls SES with the config set and message tags, then stores the `MessageId` and marks it `sent`.
5. When no `queued`/`sending` sends remain: mark `sent`. If `public`, set `published_at` and purge the Cloudflare cache tag `newsletter`.

**Sequences**
The minute tick finds `enrollments` with `next_step_at <= now`, claims each one, queues its send, and advances `step` and `next_step_at`. Respects the sequence's send window (for example 08:00–20:00 Europe/Amsterdam) and exits when the subscriber gets an exit tag or unsubscribes.

**Inbound events (replacing Kajabi automations)**
`POST /v1/events {email, name: "purchased", props: {product: "…"}}` from Stripe or the course platform → matching `automations` → add tags, enroll in sequences. A purchase brings product emails and marketing emails, and the newsletter too if the buyer ticked the box for it at checkout.

**SES events**
Bounce (permanent) or complaint → subscriber `bounced`/`complained` + suppression. Click → `events` + stats, flagged `bot_suspected` if it comes within ~10 s of delivery or hits every link at once. Delivery/open → stats. An open is counted only, never kept per person: it writes no `events` doc and doesn't change the subscriber, so `last_engaged_at` comes from clicks. Every event also counts in `send_stats`.

**Rendering**
Single source: Markdown (GitHub's flavour, with a line break kept as one) and one shortcode, a button on a line of its own: `::button[Label](https://…)`. Images (`![alt](url)`) and dividers (`---`) are Markdown's own. `src/domain/render.ts` parses it with `marked` and renders it three ways:
- Email: a single column of tables, 600 pixels at most, with every style inline, as email clients drop a stylesheet. The button is a table cell, which every client shows as a button.
- Plain text, the email's second part, from the same source: each link's address beside its text, a button as its label and address, an image as its alt text.
- Web: clean semantic HTML returned by `/public/issues/{slug}` for Astro, with no styles, tracking or personalization tags. The button is a link with the class `button`, for the site to style.

Raw HTML in the source is shown as text, and a link, image or button whose address isn't http(s) or mailto keeps only its text, so a source can't add a script or a tracking pixel. The layout is written by hand rather than with react-email: it is one column, and react-email would bring React and JSX, which Node's type stripping doesn't run. The footer with the physical address and the unsubscribe link comes with sending to the list, which knows the subscriber; personalization too.

## API and MCP surface

**REST** (`/v1`, bearer API key)

- Subscribers: `GET/POST /subscribers`, `GET/PATCH/DELETE /subscribers/{id}`, `POST /subscribers/import`, `POST /subscribers/{id}/tags`, `POST /subscribers/{id}/categories` (join and leave), `POST /subscribers/{id}/links` (the signed links of an email of a category), `GET /subscribers/{id}/activity`
- Categories: `GET /categories`, `PUT /categories/{slug}` to add one or change its name and description
- Suppressions: `GET/PUT/DELETE /suppressions/{email}`, to check, add and lift one address. Someone on the list can't be added as a subscriber.
- Broadcasts: CRUD, `POST /{id}/preview`, `/{id}/test`, `/{id}/schedule`, `/{id}/cancel`, `/{id}/publish`, `GET /{id}/stats`
- Sequences: CRUD, `POST /sequences/{id}/enroll`, `/unenroll`
- Forms: `GET /forms`, `GET/PUT /forms/{slug}`
- Automations, assets (`POST /assets` multipart → resized, hashed, public URL), `POST /events`
- Transactional email: `POST /transactional`, with the `transactional` scope only
- Test email: `POST /test-email {to, subject?, markdown?}`, with the `send` scope as well as `write`, sends a test email to one address that isn't suppressed: any address in production, the mailbox simulator only in the development stage. Without `markdown` its text is fixed; with it, the body is rendered as a broadcast's is.
- Render: `POST /render {markdown}`, with the `write` scope, answers with what a source becomes: the email's HTML and plain text, and the web page's HTML.
- `GET /stats/overview` (list growth, unsubscribes, bounce and complaint rates)
- `GET /stats/sends?from&to&group_by=label|category|kind`: sends, deliveries, bounces, complaints, opens and clicks from `send_stats`
- `GET /openapi.json`: the OpenAPI document, made from the same zod schemas that check the requests

An answer that isn't a success is JSON with `error` (a code, for example `suppressed`) and `message`.

**Public** (no auth; the token signs the request): `GET /public/forms/{form}` (the consent text), `POST /public/subscribe/{form}`, `POST /public/confirm`, `POST /public/u/{token}` (one-click), `POST /public/unsubscribe`, `GET|PUT /public/preferences` (the token in the `Link-Token` header), `POST /public/erase`, `GET /public/issues`, `GET /public/issues/{slug}`, `GET /public/rss.xml`

**MCP tools** (thin wrappers over the service layer)

`search_subscribers`, `get_subscriber`, `add_subscriber`, `tag_subscribers`, `import_subscribers`,
`list_broadcasts`, `create_broadcast`, `update_broadcast`, `preview_broadcast`, `send_test`, `schedule_broadcast` (needs `send` scope), `cancel_broadcast`, `publish_broadcast`,
`list_sequences`, `create_sequence`, `enroll_in_sequence`,
`send_transactional` (needs the `transactional` scope),
`upload_asset`, `get_broadcast_stats`, `get_list_stats`, `get_send_stats` (split by label, category or kind), `count_audience` (dry-run a tag filter before sending).

`schedule_broadcast` returns the resolved audience size and asks for an explicit `confirm: true` on a second call, as a guard against an agent sending by accident.

## Repository layout

```
newsletter/
  infra/                 CDK app (TypeScript): access (deploy and read-only roles), email (the sending domain) and api stacks; workers, cdn and monitoring as they are built
  src/
    domain/              models (zod), audience resolution, rendering (Markdown to the email and the page)
    services/            subscribers, broadcasts, sequences, sending, tracking (pure logic + repo calls)
    repo/                Mongo access, indexes, migrations
    api/                 the Hono app: the routes under /v1 and the sign-in with API keys
    adapters/            email.ts (the EmailSender, through SES), parameters.ts (Parameter Store), turnstile.ts; scheduler.ts and cloudflare.ts to come
    entrypoints/         web.ts (the Hono app + MCP), keys.ts (API keys), start-broadcast.ts, sender.ts, tick.ts, events.ts
  tests/                 unit (no database), integration (a real MongoDB from mongodb-memory-server; aws-sdk-client-mock for AWS)
  scripts/               kajabi-import.ts
  .github/workflows/     ci.yml (the checks and a synth on every PR), deploy.yml (OIDC; deploys main to dev, then to prod)
```

`EmailSender` is an interface, so SES can later be swapped for Lettermint by adding one adapter.

## Operations

- **Alarms** (SNS → email): SES bounce rate > 2%, complaint rate > 0.08%, DLQ not empty, Lambda errors, broadcast stuck in `sending` > 1 h, budget thresholds.
- **Logs**: structured JSON (Powertools for AWS Lambda), 30-day retention, never log email bodies.
- **Backups**: Atlas backups as far as the tier offers them, plus a nightly `mongodump` of the `newsletter` database to S3 if the tier has none. The consent log is append-only.
- **GDPR**: unsubscribers are erased 12 months after they unsubscribe. "Delete my data" on the preferences page, and `DELETE /subscribers/{id}`, erase personal data right away; that keeps a hashed email in suppressions so the person isn't re-imported, and logs the erasure. Document processors: AWS (SES), MongoDB, Cloudflare.
- **No access log on the API.** Some paths and queries hold a subscriber's address (`/suppressions/{email}`, `/subscribers?email=`), and the function logs no requests either.

### Estimated monthly cost (prod)

| Item | € / month |
|---|---|
| SES, ~200–300k emails, à la carte | 20–30 |
| Lambda, SQS, API Gateway, EventBridge, CloudWatch | 2–6 |
| S3 + CloudFront | 1–3 |
| **Total excluding Atlas** | **~25–40** |
| Atlas | whatever the existing cluster costs today, until it moves to M10 |

Everything except SES is pay-per-use, so the dev stage costs close to nothing. Optional upgrades later: provisioned concurrency (~€10), private networking with PrivateLink and a NAT (~€50, plus Atlas M10 if the cluster is smaller).
