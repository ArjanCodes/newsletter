---
name: housekeeping
description: Review and tidy code before finishing development work in the newsletter repo — simplicity, performance, unused code and dependencies, design (coupling, cohesion, DRY, KISS, YAGNI, single responsibility), security. Run the short pass before finishing any change (before saying it's done, committing or opening a PR); run the full pass when asked for housekeeping or a cleanup: it also checks for updates, known vulnerabilities, stale suppressions and stale skills.
---

# Housekeeping

The code quality rules for this repo live here. Other docs point to this
skill instead of keeping their own.

## When

- **Short pass:** before finishing any development work: before saying it's
  done, committing, or opening a PR. Look at the change (`git diff main`)
  and the code right around it, not the whole repo.
- **Full pass:** when asked for housekeeping or a cleanup. Same questions,
  over a folder, a module or the whole repo, and then "Upkeep" below.

Fix what you find as part of the work when it's small and clearly better.
Something bigger or out of scope becomes an issue (see "Tracking work in
GitHub issues" in newsletter-guidelines). Don't make changes just to have
something to show: "nothing to tidy" is a fine answer.

## The questions

1. **Shortest solution.** Looking at the problem as a whole, is this the
   shortest solution that fully solves it? Could a different approach, an
   existing function, the standard library or something AWS or MongoDB
   already does make most of the new code unnecessary?
2. **Simpler, same behaviour.** Can code be removed, merged or straightened
   without losing functionality? Fewer branches, fewer states, fewer
   layers; a few clear lines over a clever general solution.
3. **Unused things.** Is there code, a parameter, a type, a test helper, a
   file, a dependency, a cloud resource, a permission or an index that
   nothing uses any more, including what this change made obsolete? Remove
   it. A dependency is used only if something imports it: grep for it,
   don't trust the name.
4. **Performance, cheaply.** Is there an easy win that adds no complexity:
   work repeated in a loop, a database call per subscriber that could be
   one call for the batch, a query without an index over a collection that
   grows, a client made on every call instead of once? Skip anything that
   needs caches, extra state or new machinery to pay off.
5. **Design.**
   - **KISS / YAGNI:** no speculative abstractions, options or extension
     points "for later".
   - **DRY:** the same knowledge (a rule, a format, a constant) lives in one
     place. Three similar lines beat a premature helper; repeat logic that
     must change together does not.
   - **Single responsibility and cohesion:** each function, module and file
     does one thing, and what belongs together sits together. If a file
     grows too big, mixes concerns, or new code has no natural home, split
     a module, move a file or add a folder.
   - **Coupling and abstraction:** modules talk through small, clear
     interfaces; nothing reaches into another's internals. An abstraction
     earns its place by hiding something real, not by wrapping one call.
   Keep restructuring proportional: move things because it makes the code
   clearer now, not for hypothetical needs.
6. **Easier to work on.** Would a better name, a short comment saying *why*,
   a test for the case just fixed, or a gotcha added to a skill save the
   next person time? Do the docs (README, `docs/design.md`) still match
   the code?
7. **Security.** Does the code touch one of these? Then read it as someone
   who wants to misuse it would. Otherwise there is nothing to do here.
   - **Subscriber data** (addresses, consent, IP addresses, what someone
     clicked): can it reach a log, an error message, a test fixture or the
     answer of a public endpoint?
   - **A public endpoint** (`/public/*`: forms, confirm, unsubscribe, the
     archive): can it tell a stranger whether an address is on the list,
     be used to flood someone with confirmation emails, or show an issue
     that isn't public?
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

   The repository is public. A security problem you can't fix in this
   change does not get an issue: describe it in your summary, so the
   maintainer decides where it goes.

## Upkeep

Only in the full pass, and always for the whole repo, even when the pass
is about one folder: these checks need the network and aren't about one
piece of code.

1. **Updates.** What has a newer version?
   - The dependencies (the code and the infrastructure share one
     `package.json`): `pnpm outdated </dev/null`, then `pnpm update` for
     the patch and minor ones. pnpm skips a release younger than seven
     days (`pnpm-workspace.yaml`).
   - pnpm itself: `packageManager` in `package.json`. Take the newest
     release that is seven days old (`npm view pnpm time`).
   - Node.js: `.node-version`, `engines` in `package.json` and the runtime
     of the functions in `infra/` change together, and only once Lambda
     has the new version out of preview.
   - The actions in `.github/workflows/`, pinned by commit:
     `gh api repos/<owner>/<action>/releases/latest --jq .tag_name`, and
     the commit of that tag with
     `gh api repos/<owner>/<action>/commits/<tag> --jq .sha`.
   - The CDK's feature flags in `cdk.json`:
     `pnpm exec cdk flags --unstable=flags`. A flag can change what is
     deployed, so look at `cdk diff` before taking one.

   Updates are done by hand, here: take the patch and minor ones together
   in one PR, with every check under "Checks" run. A major version, or an
   update that breaks something, gets its own issue.
2. **Known vulnerabilities.** `pnpm audit --prod </dev/null`, and the open
   Dependabot alerts (the maintainer turns them on in the repository's
   settings):

   ```sh
   gh api 'repos/ArjanCodes/newsletter/dependabot/alerts?state=open' --jq '.[] |
     "\(.security_advisory.severity)  \(.dependency.package.name)  \(.dependency.manifest_path)  \(.security_advisory.summary)"'
   ```

   Fix each one by updating. One that can't be fixed yet gets an issue
   that says so.
3. **Suppressions.** Is every lint-disable comment, type-check ignore and
   skipped test still needed? Take it out and run the checks: if they
   pass, it stays out.
4. **Skills.** Is every gotcha in `.agents/skills/` still true? Does the
   file, function or setting it names still exist? Fix or remove the ones
   that aren't, and merge the ones that say the same thing.
5. **The repo.** Close issues whose work is done and tick their roadmap
   items. Delete branches that are merged.
6. **The bill.** Is anything running in AWS that nothing uses, and does
   last month's cost still match "Estimated monthly cost" in
   `docs/design.md`? Say what differs.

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

## Report

In the summary of the work, say in a line or two what housekeeping changed,
or that it found nothing. Mention anything left for later with its issue.
After a full pass, also say what upkeep found: what was updated, what is
waiting for a major version, and which alerts are open.
