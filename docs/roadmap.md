# Roadmap

The order of the work. Why it is in this order, and when that changed, is
in [decisions.md](decisions.md). Concrete work is tracked in GitHub issues;
an item that has one shows its number.

Where we are (2026-12-05): nothing is built. The repo has the design, this
roadmap and the working guidelines. Next is step 1, which starts with what
only the maintainer can do (the AWS accounts and the request for SES
production access) and with the questions under "Still to decide".

Finished items are kept to one line, with the PRs where the details are.
How things work is in the design note: [design.md](design.md).

The steps add up to about eight or nine weeks of part-time work. Steps 4
and 6 don't depend on step 5 and can move.

## Still to decide

Each of these holds up the step it names. When one is decided it gets an
entry in [decisions.md](decisions.md) and leaves this list.

- **The Atlas cluster** (before step 1's infrastructure): which AWS region
  and tier is it, and do other apps share it? Everything is deployed in
  the cluster's region. If it's on Google Cloud, the newsletter gets a
  small cluster of its own on AWS.
- **Language** (before step 1's scaffold): Python is proposed, with AWS CDK
  in Python. TypeScript only wins if SST is preferred for the
  infrastructure.
- **Domains** (before step 1's SES setup): the address newsletters come
  from, and the subdomains for the bounce address (`mail.`), images
  (`cdn.`), tracked links (`links.`) and the API.
- **Open tracking** (before step 3's events): proposed is clicks per
  person and opens as totals only, which avoids most of the EU privacy
  question.
- **A name for the product.** Can wait.

## 1. Foundations

Accounts, sending rights and an empty system that deploys. Partly by hand,
by the maintainer, as marked.

- [x] **Repository, skills and roadmap.**
- [ ] **AWS Organization** (maintainer): a management account, a production
      and a development account for ArjanCodes, and one sign-in for all of
      them with IAM Identity Center. Eggflame's account comes later.
- [ ] **Guardrails for the accounts:** policies that refuse regions outside
      the chosen one (`us-east-1` only for global services: IAM,
      certificates for CloudFront, billing), turning off CloudTrail and
      leaving the organization. Budgets with email alerts, and invoices as
      PDF by email.
- [ ] **Atlas:** the `newsletter` database, and database users for the
      Lambda roles that sign in through AWS IAM
      ([design.md](design.md#network-and-access-lowest-cost-setup)).
- [ ] **SES in the production account:** the domain verified, DKIM, a
      bounce address on a subdomain, a DMARC record (starting at `p=none`
      with reports), and a configuration set that reports events. **Ask for
      production access first** (maintainer): it can take days. Ask for a
      sending rate of about 50 a second.
- [ ] **Scaffold:** the infrastructure app with a development and a
      production stage, the code package, tests, and CI that checks every
      PR and deploys `main` (through GitHub's OIDC, with no stored AWS
      keys). A read-only role for agents and the CLI. This PR also fills in
      the checks and commands the skills leave open.

## 2. List and consent

- [ ] **Subscribers:** adding, changing and removing them, tags, the
      consent log and the suppression list, behind API keys with scopes.
- [ ] **Forms** with double opt-in: the public subscribe address, the
      check against bots, the confirmation email, and the confirm and
      unsubscribe pages with signed links.
- [ ] **Sending single emails** through SES (the confirmation email is the
      first).
- [ ] **Kajabi import script,** with a dry run and a report of the rows it
      skipped.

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
      account.
- [ ] **Alarms:** bounce and complaint rates, messages that failed, errors,
      and a broadcast that stays in "sending".

## 4. MCP server

- [ ] **The tools** over the same code as the API, with the scopes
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
      platform arrive at `/v1/events`.

## 6. Public archive

- [ ] **Public issues:** the list, one issue and an RSS feed, for issues
      marked public once they're sent.
- [ ] **On the website:** the Astro site shows them from the API, cached at
      Cloudflare and refreshed when an issue is published. If that proves
      troublesome: a deploy hook that rebuilds the site.

## 7. Migration and cutover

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
- **Topics:** unsubscribing from one kind of email and staying on the
  rest.
- **A second sending provider** (Lettermint) behind the same interface, if
  sending from EU-only infrastructure becomes a requirement.
- **A/B tests** of subject lines, and saved segments beyond tags.
