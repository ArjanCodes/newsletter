---
name: newsletter-guidelines
description: Standard working guidelines for the newsletter platform codebase. Use for any development work in this repo — writing or changing code or infrastructure, adding dependencies, restructuring files, and merging PRs.
---

# Newsletter working guidelines

Follow these whenever you work in this repo.

## Work in a worktree

Several development jobs run at the same time, so each one gets its own
git worktree; nobody edits the main checkout directly.

- **Before changing any file**, get a worktree on a new branch from the
  latest `origin/main`, and do all the work there. Questions that only read
  the code need none.
  - **In T3 Code** (its `t3_*` tools are there): move the thread into one
    with `t3_worktree_handoff` (`startFromOrigin: true`), so T3 shows the
    change and runs its commands from the same folder. A worktree made
    with `git worktree add` is unknown to T3. `t3_worktree_status` says
    whether the thread has one.
  - **Elsewhere:** `git fetch origin && git worktree add
    .claude/worktrees/<name> -b <branch> origin/main` (or `EnterWorktree`).
- A new worktree has no `node_modules`: run `pnpm install` before building
  or testing. It needs Node.js 26 (`.node-version`) and pnpm, in the
  version `packageManager` in `package.json` names. Where `pnpm` isn't on
  the PATH, `npx pnpm@<that version>` in its place does the same.
- **When the PR is merged**, clean up: leave the worktree, remove it (`git
  worktree remove <path>`, the path `t3_worktree_status` or `git worktree
  list` gives), delete the branch locally and on GitHub (`git branch -D
  <branch>`, `git push origin --delete <branch>` if the merge didn't),
  `git worktree prune`, and `git pull` on `main` in the main checkout.

## Code quality: the housekeeping skill

- The rules for simple, well-designed code (shortest solution, KISS, YAGNI,
  DRY, cohesion, coupling, structure, unused code and dependencies,
  security) are in the `housekeeping` skill. Write code with them in mind
  from the start.
- Updating dependencies and checking for known vulnerabilities happen in
  that skill's full pass ("Upkeep"), by hand: there are no automatic
  update PRs.
- **Before finishing any development work** (saying it's done, committing,
  opening a PR), run the housekeeping skill's short pass.

## Prefer existing dependencies

- Before adding a dependency, check what's already in use: the project's
  dependency file, and the one of the infrastructure code if it has its own.
- Use an existing dependency (or the standard library) when it can do the
  job reasonably.
- Only add a new dependency when nothing in place fits, and say why in your
  summary.

## Real subscribers and production

The list holds real people's addresses and their consent, and one wrong
send reaches 40,000 of them.

- **Never send to real addresses while developing or testing.** Use the SES
  mailbox simulator or your own address in a test send, from the
  development stage. It shares its AWS account, and so its SES
  reputation, with production.
- **Never copy subscriber data out of production**: not into a test
  fixture, a log, an issue, a PR or a chat. Make up data for tests.
- **Production changes only through a merged PR** and the deploy that
  follows it. No changes by hand in the AWS console, with the CLI or in
  Atlas, except what [docs/roadmap.md](../../../docs/roadmap.md) lists as
  the maintainer's own setup, and the API keys the maintainer makes.
- Reading production (logs, stats, resources) to find a problem is fine.
- **The repository is public.** The docs, comments, issues and PRs say how
  the system works, not how production is set up and protected in detail:
  no account numbers, names of resources or network access rules. Those
  stay with the maintainer.

## Capture lessons as skills

- When you learn something during development that would make the work go
  better next time (a gotcha, a working command, a pattern that fits this
  codebase, a mistake to avoid), record it as a skill in `.agents/skills/`.
- Skills live only in `.agents/skills/` (the open Agent Skills format), so
  every coding agent can read them: `.claude/skills` is a symlink to that
  folder because Claude Code only looks there, and the root `AGENTS.md`
  points other agents at it (don't list the skills there).
- Add it to an existing skill when it fits one (including this file);
  otherwise create a new skill with a focused name and a clear
  `description` saying when to use it.
- Keep entries short and concrete. Update or remove ones that turn out to
  be wrong.

## Gotchas

Add them here as they turn up, a few lines each: what goes wrong, and
what to do instead.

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
- **A value from a request in an aggregation pipeline goes in
  `$literal`.** Without it, MongoDB reads a string that starts with `$`
  as the name of a field: a tag named `$email` would become the
  subscriber's address.
- **A bundled function is CommonJS,** in a `.js` file. To run one from
  `cdk.out` by hand, copy it out of the repo as `.cjs` first: inside the
  repo Node reads `.js` as an ES module.
- **Biome leaves Markdown alone** (`biome.json`). Its formatter would
  rewrite the tables in the docs and AWS's rules in the `aws-project`
  skill, which have to stay as AWS wrote them.

## Tracking work in GitHub issues

Bugs, features and chores are tracked as issues on `ArjanCodes/newsletter`.
`docs/roadmap.md` is the plan: the order of the work. The reasons for that
order, and changes to it, go in `docs/decisions.md` as a dated entry.
Issues hold the concrete work.

- **Before starting work**, look for its issue (`gh issue list --search
  "<words>"`, or `--state all`). If there is none, open one, unless the
  change is trivial (a typo, a one-line fix). Link the issue to the thread
  (`link_issue`) when that tool is available.
- **One label per issue for its kind:** `bug` (something broken),
  `enhancement` (a feature or a change in behaviour), `chore` (upkeep:
  dependencies, CI, refactoring, tests, tooling) or `documentation`.
- **Keep issues short:** what and why in a few lines, then "Done when" with
  what has to be true. For a bug: the steps, what happens, what should
  happen.
- **Found something you won't fix now?** A bug the tests turned up that is
  out of scope, a follow-up, a "still to do" in a PR: open an issue for it
  instead of leaving it only in a PR description, and mention its number
  in the PR.
- **PRs close their issue:** put `Closes #N` in the PR description (one
  line per issue) so merging closes it.
- **Roadmap items and issues:** when an issue is opened for a roadmap item,
  add its number to the item (`- [ ] **Forms.** (#12) …`). Tick the item
  when the issue closes. Only open issues for roadmap items that are about
  to be worked on, not the whole list in advance.
- **Finishing a roadmap item:** tick it in the PR that finishes it and
  shrink it to one line with the PR numbers. The details belong in the PR
  and the design note (`docs/design.md`); a follow-up the item mentioned
  becomes an open item or an issue.
- **A decision from "Still to decide"** in the roadmap gets an entry in
  `docs/decisions.md`, leaves that list, and `docs/design.md` is brought in
  line with it, all in one PR.
- **The repository is public.** Issues and PRs must not contain private
  details: no subscriber addresses, email contents, tokens, keys or
  account numbers. Describe the case in general terms instead.

## Merging PRs

- **The maintainer approves the work first.** When the work is done, say
  so and stop: the maintainer reviews it. Open a PR only when asked for
  one. Never open a PR and merge it on your own.
- **Then merge it yourself once CI passes:** after opening a PR you were
  asked for, watch it and merge it as soon as all its CI jobs pass,
  without asking again. A PR that triggers no workflow merges right away.
  Failed checks get fixed, not merged. Don't use GitHub's auto-merge
  (`gh pr merge --auto`): `main` has no required status checks, so it
  would merge before CI finishes.
- After merging a PR, clean up its worktree and branch and pull `main` in
  the main checkout (see "Work in a worktree") **before**
  settling/organizing the thread.
