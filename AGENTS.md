# Working in this repo

This repo's instructions for coding agents are skills in `.agents/skills/`,
one folder per skill, each with a `SKILL.md`: YAML frontmatter with a `name`
and a `description` (when to use it), then the instructions.

If your agent loads skills by itself, it already has them. Otherwise:

1. **Before any work**, read `.agents/skills/guidelines/SKILL.md` and
   `.agents/skills/project/SKILL.md` in full. The first holds the rules
   for every change: worktrees, issues, PRs and code quality. The second
   holds what this project is, its commands and its gotchas.
2. Read the `description` of every other skill in `.agents/skills/*/SKILL.md`,
   and read the whole `SKILL.md` whenever it applies to your task.
3. Paths in the skills are relative to the root of the repo.

Edit the skills in `.agents/skills/`. `.claude/skills` is a symlink to that
folder, for a tool that only looks there. A repo that takes its skills from
a shared baseline changes those there, not here ("Shared skills" in
`guidelines`).
