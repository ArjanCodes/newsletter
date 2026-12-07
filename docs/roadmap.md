# Roadmap

The order of the work. Why it is in this order, and when that changed, is
in [decisions.md](decisions.md). Concrete work is tracked in GitHub issues;
an item that has one shows its number.

Where we are (2026-12-07): the scaffold is built. It is an empty system
with a health check, in a development and a production stage, with CI and
a deploy of `main`. SES can send: the sending domain is verified and the
account has production access. What is left of step 1 waits for its
moment or for the maintainer (budgets, the Atlas user for production,
higher sending limits, DMARC reports). Next is step 2, starting with
subscribers.

Finished items are kept to one line, with the PRs where the details are.
How things work is in the design note: [design.md](design.md).

The steps add up to about eight or nine weeks of part-time work. Steps 4
and 6 don't depend on step 5 and can move.

## Still to decide

Each of these holds up the step it names. When one is decided it gets an
entry in [decisions.md](decisions.md) and leaves this list.

- **Domains** (before step 2's forms and step 3's assets and links): the
  subdomains for the API, images (`cdn.`) and tracked links (`links.`).
- **Open tracking** (before step 3's events): proposed is clicks per
  person and opens as totals only, which avoids most of the EU privacy
  question.
- **A name for the product.** Can wait.

## 1. Foundations

Sending rights and an empty system that deploys, in the one AWS account
ArjanCodes has for this. Partly by hand, by the maintainer, as marked.

- [x] **Repository, skills and roadmap.**
- [ ] **Budgets** (maintainer): budgets with email alerts, and invoices as
      PDF by email.
- [x] **The first deploy:** `cdk bootstrap`, the access stack, the
      deploy's secrets on GitHub and the development stage. (#7)
- [ ] **Atlas** (maintainer): a database user for the role of
      production's function, which signs in through AWS IAM
      ([design.md](design.md#network-and-access-lowest-cost-setup)). The
      role exists once `main` has deployed. Done: the cluster's host name
      in Parameter Store, and the user for development.
- [ ] **SES:**
  - [x] **The domain as an identity,** with DKIM and the bounce address
        on `mail.`. (#9)
  - [x] **Its DNS records:** the domain, DKIM and the bounce address are
        verified.
  - [x] **Production access:** granted, with 50,000 emails a day and 14 a
        second.
  - [ ] **Higher sending limits** (maintainer), before step 7's
        migration: about 50 a second, and a daily quota with room above
        one send to the whole list. They are asked for in Service Quotas.
  - [ ] **DMARC reports:** the record exists, at `p=none`; it needs an
        address for the reports.
  - [ ] **A configuration set that reports events.** Until it does, SES
        forwards bounces and complaints to the sender's mailbox; that
        forwarding is turned off with it.
- [x] **The Lambda runtime:** Node.js 26 on arm64. (#7)
- [x] **Scaffold:** the infrastructure app with both stages, CI, the
      deploy of `main` and the read-only role. (#7)
- [x] **The Node.js setup.** (#7)

## 2. List and consent

- [ ] **Subscribers:** adding, changing and removing them, tags, the
      consent log and the suppression list, behind API keys with scopes.
- [ ] **Categories:** the kinds of email the list gets, defined by the
      maintainer: at the start the newsletter, marketing emails and
      product emails. Every broadcast and sequence belongs to a category
      and skips the people who left it. An email's unsubscribe link, and
      the one-click unsubscribe of a mail client, leave that category
      only. A second link, "Manage your preferences", opens a page where
      each category can be turned on or off, with one button to
      unsubscribe from everything.
- [ ] **Forms** with double opt-in: the public subscribe address, the
      check against bots, the confirmation email, and the confirm and
      unsubscribe pages with signed links. A message below each form says
      which categories of email it brings: signing up for the newsletter
      or for a lead magnet brings the newsletter and marketing emails.
      That text is kept in the consent record.
- [ ] **Sending single emails** through SES (the confirmation email is the
      first). The development stage can send only to the mailbox simulator
      and the test addresses: in its role's permissions if SES can limit
      recipients there, otherwise in the code that calls SES.
- [ ] **Kajabi import script,** with a dry run and a report of the rows it
      skipped. Everyone imported gets the newsletter and marketing
      emails, and existing customers get product emails too.

## 3. Broadcasts

- [ ] **Rendering:** Markdown to the email (with a plain-text part) and to
      the web page, from one source.
- [ ] **Assets:** uploading an image, resized and named by its content,
      served from the `cdn.` domain.
- [ ] **Preview, test send, schedule and cancel.**
- [ ] **Sending to the list:** the start of a broadcast, the queue, and the
      sender held under the SES sending rate, with nobody emailed twice.
- [ ] **Events:** deliveries, bounces, complaints, opens and clicks from
      SES, the suppression list kept up to date, statistics per issue and
      per link, and clicks by scanners left out.
- [ ] **Tracked links on the `links.` domain,** over HTTPS.
- [ ] **A trial send to 40,000** simulated recipients in the development
      stage.
- [ ] **Alarms:** bounce and complaint rates, messages that failed, errors,
      and a broadcast that stays in "sending".

## 4. MCP server

- [ ] **The MCP SDK:** version 2 with its Hono adapter if it is stable,
      otherwise version 1.
- [ ] **The tools** over the same code as the API, their inputs from the
      API's zod schemas, with the scopes
      enforced and a confirmation before a send
      ([design.md](design.md#api-and-mcp-surface)).
- [ ] **Connected to Claude Code,** and one whole issue written, tested,
      scheduled and sent through MCP alone.

## 5. Sequences and automations

- [ ] **Sequences:** steps with delays, enrolling, the every-minute tick,
      sending hours, and leaving on a tag or an unsubscribe.
- [ ] **Automations:** a tag added, a form submitted or an event from
      outside starts a sequence or adds a tag.
- [ ] **Events from outside:** purchases from Stripe and the course
      platform arrive at `/v1/events`. A purchase brings product emails
      and marketing emails, and the newsletter too if the box for it was
      ticked at checkout.

## 6. Public archive

- [ ] **Public issues:** the list, one issue and an RSS feed, for issues
      marked public once they're sent.
- [ ] **On the website:** the Astro site shows them from the API, cached at
      Cloudflare and refreshed when an issue is published. If that proves
      troublesome: a deploy hook that rebuilds the site.

## 7. Migration and cutover

- [ ] **The Atlas cluster to AWS** (maintainer): tier M10 with full
      backups, in the Region of the deployment. The new host name goes in
      Parameter Store and a deploy picks it up.
- [ ] **Inventory:** every automation and sequence Kajabi runs, each with
      what replaces it here.
- [ ] **The final import** of subscribers, tags and consent dates. Someone
      halfway through a sequence continues at the same step.
- [ ] **Warming up:** the first sends go to the people who clicked in the
      last 90 days, then to more of the list over two or three sends, with
      an eye on bounces and complaints.
- [ ] **Switching over:** the website's forms post to the new system, then
      Kajabi's email is turned off.
- [ ] **DMARC to `p=quarantine`** once the reports are clean.

## Later

Ideas we want, in roughly this order, once the steps above are done.

- **Private networking.** The functions in a private network with
  PrivateLink to Atlas. Left out on 2026-12-05 for its cost
  ([decisions.md](decisions.md#2026-12-05-the-lowest-cost-setup-first)).
- **An instance that's always warm,** if the free keep-warm ping doesn't
  hide cold starts well enough.
- **Eggflame:** a second deployment of the same code, in its own AWS
  account with its own database.
- **A second sending provider** (Lettermint) behind the same interface, if
  sending from EU-only infrastructure becomes a requirement.
- **A/B tests** of subject lines, and saved segments beyond tags.
