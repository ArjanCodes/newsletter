# Decisions

Decisions that shaped the [roadmap](roadmap.md) or the product, newest
first, with the reason for each. Decisions about how something works go in
the design note ([design.md](design.md)); this file is for the order of
the work and the choices behind it.

Add an entry when the plan changes: what was decided, why, and what moved.
What is still open is under "Still to decide" in the roadmap.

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
