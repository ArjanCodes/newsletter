# Decisions

Decisions that shaped the [roadmap](roadmap.md) or the product, newest
first, with the reason for each. Decisions about how something works go in
the design note ([design.md](design.md)); this file is for the order of
the work and the choices behind it.

Add an entry when the plan changes: what was decided, why, and what moved.
What is still open is under "Still to decide" in the roadmap.

## 2026-12-15: The development stage sends to the mailbox simulator only

The plan gave the development stage a short list of test addresses besides
the SES mailbox simulator. Those addresses are people's own, so they can't
be in the public repo: the maintainer would have kept them in Parameter
Store by hand, and every deploy would have depended on it.

A test email to a real inbox comes from production's `POST
/v1/test-email` instead, with a key that has the `send` scope. The
development stage sends to the simulator only, which its role enforces,
and needs no setup.

## 2026-12-08: The forms before the sending, with a stub

The forms need the confirmation email, which the roadmap's next item,
"Sending single emails", builds. The forms come first all the same: they
send through an `EmailSender` interface, and until that item puts SES
behind it, the sender sends nothing and logs which email it skipped, never
to whom. Nobody uses the forms before step 7's switch-over, so nothing is
lost, and the two items stay small enough to review on their own.

The Forms item is built in parts: subscribing and confirming (#25), then
the unsubscribe and preferences links, then the pages on the website.

## 2026-12-08: Send statistics by label

The maintainer wants a record of how many emails the platform sends, and
their opens and clicks, split by where they come from: the B2B portal,
the newsletter, a campaign like Black Friday.

- **A label, not a category.** Categories are what people can
  unsubscribe from; an app or a campaign is not. A label is free text on
  a broadcast, a sequence or a transactional call, one per email, so the
  totals never count an email twice. A label needs no setting up first.
- **Counters per day,** by kind, category and label, kept for as long as
  the platform runs. They hold no personal data, so they can outlive the
  raw events, which expire after 13 months.
- **Opens and clicks for what is tracked:** broadcasts and sequences.
  Transactional emails count without them.
- **Opens as totals only,** as decided the same day (below).
- **In step 3,** with the events that feed it. The transactional emails
  of step 2 carry their label from the start, so their sends can be
  counted when the counters arrive.

## 2026-12-08: Opens are counted as totals only

Opens are counted per issue and in the send statistics, but never per
person: an open adds to the counters and nothing else, so no
record says that someone opened an email. Clicks are kept per person, as
proposed.

- **Most of the EU privacy question goes away.** An open is read from a
  pixel the email loads without the reader doing anything, so recording
  it per person is what raises the question of consent. A click is
  something the reader does, and it is what engagement is measured by:
  `last_engaged_at`, and who gets the first sends while warming up.
- **Opens are a rough number anyway.** Mail clients that load images in
  advance, Apple's above all, open every email, so a total is all the
  number can say.

It was under "Still to decide" in the roadmap, before step 3's events,
and leaves that list.

## 2026-12-08: Transactional email, in step 2

The platform sends emails that aren't marketing: the confirmation email,
and the ones that confirm a change of preferences or an erasure. Other
ArjanCodes apps need the same for their receipts, course access and
sign-in links. Both are handled here, as transactional email, in step 2.

- **In step 2,** next to sending single emails: they share the sender,
  and the forms need the platform's own emails before anything else is
  sent.
- **Apart from the marketing emails.** A transactional email belongs to
  no category, so leaving one can't stop it, and it carries no
  unsubscribe link. It still skips the suppression list: an address that
  bounced or complained gets nothing.
- **No open or click tracking.** Their links arrive as written, which a
  sign-in or access link has to. They still count in the send
  statistics: sent, delivered, bounced and complained, by label.
- **An MCP tool** sends one too, in step 4, with the same scope.
- **A scope of its own** for the API, so a key that sends receipts can't
  read the list or send a broadcast, and a key for the list can't send
  transactional email.
- **Their own SES configuration set,** so their bounces and complaints
  are counted apart from the broadcasts', and a problem in one shows up
  on its own.
- **The calling app writes the email** for now: subject and body.
  Templates stored here wait for step 3's rendering.

## 2026-12-07: The subscriber pages are on arjancodes.com

The confirm, unsubscribe and preferences pages are pages of the website,
not of the API. `newsletter.arjancodes.com` serves no pages: it answers
API calls, and its root sends people on to arjancodes.com.

- **One look and one domain** for everything a subscriber sees, next to
  the forms and the archive that were on the website already. The pages'
  design lives in the website's repository, and the API doesn't render
  HTML.
- **Opening a link changes nothing.** Mail filters open every link in an
  email. The page that opens asks the API with a POST, so a scanner can't
  confirm or unsubscribe anyone.
- **The one-click unsubscribe stays on the API.** A mail client POSTs to
  the `List-Unsubscribe` URL from its own servers, without a page, and
  nobody sees that URL.
- **The token stays out of logs.** The links carry it after `#`, which the
  browser keeps to itself, and the pages send it to the API in the
  request, not in its URL. The pages send no referrer.
- **The API accepts the website's origin only** (CORS), configured per
  stage: production's is arjancodes.com, and the development stage's is a
  preview deploy of the website at Cloudflare, which calls the
  development API.

The pages are built in the website's repository, with the Forms item.

## 2026-12-07: The service domains, in production only

Production gets three subdomains of arjancodes.com:

- **`newsletter.arjancodes.com`** for the API, the MCP server and the
  public pages. Subscribers see this name: in the confirm, unsubscribe and
  preferences pages, and in the `List-Unsubscribe` header. A name that
  says what it is reads better there than `api.`, which is also too
  generic to take for one of several ArjanCodes apps. `mail.` was not an
  option: the bounce address uses it.
- **`cdn.arjancodes.com`** for images and **`links.arjancodes.com`** for
  tracked links, as planned. Links and images on the sender's own domain
  help deliverability.

The development stage uses the names AWS gives it: API Gateway's and
CloudFront's own hostnames, and SES's default tracking domain. It sends
only to the mailbox simulator, so its links don't
need to look right, and that saves three certificates and their DNS
records, added by hand. A development link can't be mistaken for a
production one either.

What follows from it:

- **The certificates are public ACM certificates,** which are free and
  renew themselves while their validation records stay in the DNS. The
  API's is in the Region of the deployment, from the stack. The ones for
  `cdn.` and `links.` have to be in `us-east-1`, because CloudFront takes
  certificates only from there; nothing else runs or is stored there.
  The CDK can't deploy to `us-east-1`, so they are requested in ACM by
  hand and the stack gets their ARNs.
- **The distributions use SNI,** the CDK's default, which costs nothing;
  a dedicated IP would cost about $600 a month.
- **The records at Cloudflare are DNS only,** not proxied: Cloudflare in
  front of CloudFront and API Gateway would complicate the certificates
  and the caching, and would see every open and click.

## 2026-12-07: Unsubscribers are erased after 12 months

Erasing someone the moment they unsubscribe would put their address on
the suppression list, so they could never sign up again, and an
unsubscribe by mistake couldn't be undone. Keeping them for ever keeps
data that is no longer needed. So they are kept for 12 months and then
erased by MongoDB itself, with a TTL index. Someone who wants their data
gone sooner uses "Delete my data" on the preferences page, which comes
with the forms.

## 2026-12-07: The category links come with the forms

The categories item was built in two parts. The categories themselves,
and each subscriber's choice of them in the consent log, came first
(#15). The unsubscribe link, the one-click unsubscribe and the
preferences page moved to the Forms item: they need signed links and
public pages, which the forms build anyway, and they can't be put in an
email before there is one to send.

## 2026-12-07: Categories people can unsubscribe from, in step 2

The maintainer wants to define categories of email and let people
unsubscribe from one category while staying on the others. It was under
"Later" in the roadmap, as "Topics".

It moved into step 2, because it shapes three things that are built in
steps 2 and 3: what is kept about a subscriber, the unsubscribe page, and
who a send goes to. Adding it afterwards would mean changing all three.

There are at least three categories at the start:

- **The newsletter.**
- **Marketing emails.**
- **Product emails:** news about a product, for example that something
  important happened in a course.

Categories are data, not code, so the maintainer can add one later.

Every email gets two links:

- **Unsubscribe** leaves the category the email belongs to, and nothing
  else. The one-click unsubscribe of a mail client does the same.
- **Manage your preferences** opens a page where each category can be
  turned on or off, with one button to unsubscribe from everything.

What someone gets depends on how they joined:

- **Signing up for the newsletter or for a lead magnet:** the newsletter
  and marketing emails. A message below the subscribe form says so, and
  that text is kept with the person's consent.
- **Buying a product:** product emails and marketing emails, and the
  newsletter too if they ticked the box for it at checkout.
- **Imported from Kajabi:** the newsletter and marketing emails, and
  product emails too for existing customers.

## 2026-12-07: Newsletters come from arjancodes.com

The maintainer chose the domain itself as the sender, not a subdomain of
it. Emails come from `arjan@arjancodes.com`, and a reply goes to
`support@arjancodes.com`.

What follows from it:

- **One SES identity for the domain, in the infrastructure code.** An
  account has one identity for a domain, so both stages send with it
  ([design.md](design.md#components)).
- **Bounces return to `mail.arjancodes.com`,** which nothing used. SPF is
  checked on that name, so the domain's own SPF record stays as it is,
  and SPF passes in the domain's name next to DKIM.
- **The domain already has a DMARC record,** at `p=none` and without an
  address for reports. What is left of the roadmap's DMARC work is that
  address.
- **The maintainer adds the DNS records by hand.** The domain's DNS is
  not at AWS, so no stack can.

It also changed the order of the SES work. The roadmap asked for
production access first. AWS approves that request faster for a verified
domain, and the request has no field for a sending rate any more. So the
domain is verified first, then comes the request, and the higher sending
rate is asked for after that.

"Domains" in "Still to decide" shrank to what is still open: the
subdomains for images, tracked links and the API.

## 2026-12-07: The existing Atlas cluster for now, on Google Cloud

The existing cluster runs on Google Cloud, in an EU region. For that case
the roadmap proposed a small cluster on AWS just for the newsletter. The
maintainer chose to start on the existing cluster instead and to move it
once: when it goes to tier M10 with full backups, it also goes to AWS,
into the Region of the deployment.

What follows from it:

- **The functions reach the database from another cloud,** over the
  internet, with TLS and the sign-in with their AWS role. Atlas offers
  that sign-in on every tier and checks the role with AWS itself, so it
  doesn't matter where the cluster runs: the health check of the first
  deploy reached the database this way, and no password is needed. A
  query takes a little longer than it will from the same Region. The
  data stays in the EU.
- **The cluster's host name is a value in Parameter Store,** not in the
  repo. The infrastructure reads it at every deploy, so the move is a new
  value and a deploy
  ([design.md](design.md#network-and-access-lowest-cost-setup)).
- **Development and production each get their own database** on the
  cluster.

"The Atlas cluster" left "Still to decide", and the move became an item in
step 7 of the roadmap.

## 2026-12-07: Node.js 26 on Lambda, without a polyfill

Lambda's Node.js 26 runtime left preview in November 2026. The functions
run on it, on arm64, and `Temporal` needs no polyfill.

## 2026-12-05: One AWS account per business, no Organization

The plan had an AWS Organization for ArjanCodes: a management account, a
production and a development account, and one sign-in for all three. That
is more to set up and look after than one sender needs. ArjanCodes gets
one account and Eggflame gets its own.

What follows from it:

- **Development and production are two stages in the same account.** They
  share the SES sending limits, reputation and suppression list. A
  development account would have stayed in the SES sandbox, which can't
  email strangers; one account with production access can. So the
  development stage is limited to the SES mailbox simulator and a short
  list of test addresses
  ([design.md](design.md#network-and-access-lowest-cost-setup)).
- **The account-wide policies are gone:** refusing other regions, and
  refusing to turn off CloudTrail. Those need an Organization. Budgets
  with alerts and invoices by email stay.

"AWS Organization" left step 1 of the roadmap, and "Guardrails for the
accounts" became "Budgets".

## 2026-12-05: A current Node.js setup, not a copy of the other backends

The other backends are up to date in their versions, but their setup is
what Next.js asks for, and they carry libraries Node has since replaced.
This one has no Next.js, so it starts from what Node does now:

- **ES modules and a `tsconfig` for Node,** with the stricter checks on.
- **Node runs the TypeScript itself** and reads env files: no `tsx` and no
  `dotenv`. esbuild still bundles the functions for Lambda.
- **`Temporal` for dates and time zones,** not a date library. Sending
  hours in Europe/Amsterdam, delays between steps and daylight saving are
  what it is made for. It needs Node.js 26.
- **The standard library before a dependency:** `structuredClone` for
  copies, and one JSON logger.
- **One zod schema per input,** used for checking the request, for the
  OpenAPI document and for the MCP tool.
- **Lambda on arm64,** which costs less per second than x86.

Kept from the other backends: pnpm with its seven-day wait before a new
release is installed, Biome, knip, Vitest, and one `verify` command that
runs every check.

Two things can only be settled when the scaffold is built, and each got a
roadmap item: whether Lambda's Node.js 26 runtime is out of preview
(otherwise Node.js 24 with a polyfill for `Temporal`), and which line of
the MCP SDK to use (version 2 has its own Hono adapter, if it is stable
by then).

## 2026-12-05: TypeScript on Node.js, not Python

Python was the proposal. The maintainer's other backends run on Node.js
in TypeScript, so this one does too: one language and one set of tools
across them. Nothing in the design depended on Python.

- **The infrastructure is AWS CDK in TypeScript,** not SST: the design
  stays as it is, and the whole repo is in one language.
- **Hono and zod,** as in the other backends.
- **The official MongoDB driver instead of Prisma,** which the other
  backends use. Sending leans on atomic claims, `$inc` counters, TTL
  indexes and sign-in with AWS IAM, which the driver gives directly.

"Language" left "Still to decide".

## 2026-12-05: Public, under the MIT licence

The repository was made public and the code put under the MIT licence.
Since anyone can read it, the docs say how the system works, and leave
out the details of how production is set up and protected: those stay
with the maintainer.

## 2026-12-05: The plan became a roadmap, a design note and this file

The first plan was one file, `PLAN.md`. It was split the way the Sawmill
repo does it, so both projects are worked on the same way: the order of
the work in [roadmap.md](roadmap.md), how things work in
[design.md](design.md), and the reasons here. The plan's phases 0 to 6
became steps 1 to 7.

## 2026-12-05: The lowest-cost setup first

The first plan had the functions in a private network, with PrivateLink
to Atlas and a NAT gateway for everything else. That costs about €50 a
month by itself and needs an Atlas cluster of tier M10 or higher, for a
system whose other costs are about €30.

So it was left out for now. The functions run outside a private network
and sign in to Atlas with their AWS roles, so there is no database
password to leak. Two more things went for the same reason: the
always-warm instance (the every-minute tick pings the API function
instead) and Secrets Manager (Parameter Store is free).

Private networking moved to "Later" in the roadmap. Adding it changes the
infrastructure only, not the application code.

## 2026-12-05: The starting choices

Made while planning, before any code:

- **For internal use first:** the ArjanCodes newsletter and course emails,
  replacing Kajabi. With one sender there is no customer vetting, no abuse
  handling and no onboarding of other people's domains.
- **One deployment per business, not tenants.** Eggflame gets the same
  code in its own AWS account with its own database. SES keeps sending
  limits, reputation and suppression per account, so one brand's
  complaints can't hurt the other's delivery, and the code stays free of
  a tenant in every query.
- **SES for sending,** on pay-per-email pricing: about €30 a month for
  300,000 emails, against €175 at Lettermint, the EU-only alternative.
  Sending sits behind one interface, so the provider can change later.
- **Everything on AWS, next to the database.** SES events and scheduling
  are part of the platform there, which leaves little glue code. The
  existing Atlas cluster holds the data, so there is no second database to
  pay for.
- **No interface of its own.** The API, the MCP server and an agent are
  the interface. An agent may draft freely; sending to the list needs its
  own scope and a confirmation.
- **Markdown as the one source** of an issue, rendered to the email and to
  the page on the website, so the public archive needs no second copy.
- **The website reads issues from the API** and caches them, so
  publishing an issue is a change in data, not a deploy of the site.
