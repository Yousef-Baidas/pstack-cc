---
name: setup-pstack
description: Configure which models pstack-cc uses per role and at what reasoning budget. Detects your available models and writes a rule for the current project, loaded into its sessions, that overrides the skill defaults. Use for /pstack-cc:setup-pstack, "configure pstack models", "pstack budget", or changing pstack's model choices.
---

# Setup pstack

Write `.claude/rules/pstack-models.md` at the project root, a rule Claude Code loads into every session in this project, that sets the model and effort per role. The project root is the top of the git repository (`git rev-parse --show-toplevel`), or the working directory outside a repository. Each project gets its own choices, so a project that needs low effort and one that needs high never change each other.

## Steps

### 1. Detect available models

Enumerate the `model` values the `Agent` tool takes in this session, and its `effort` values up to `high`. That is the dependable source. Write a real value as `<model> <effort>`, such as `opus medium`. If you cannot detect any, ask the user which models they have access to. Never write a model or effort you have not confirmed is available. The alias `inherit` is always valid even though it is not a detected model.

### 2. Load current state

The default role-to-model mapping is [`rules/pstack-models.md`](../../rules/pstack-models.md) in this plugin, the rule at the default budget. If the project's `.claude/rules/pstack-models.md` already exists, read it and treat its `# budget` line and its role values as the current choices. Otherwise start from those defaults.

Older versions wrote the rule to `~/.claude/rules/pstack-models.md`. Claude Code loads that file into every project, and when it and a project's rule disagree neither one wins, so it must go. If it exists, show the user its budget and roles, offer them as the starting choices for this project, and at step 5 ask before deleting it. If the user keeps it, tell them it still loads into every project and can contradict this one. A line whose role is not in the default mapping is from a retired role. Drop it.

A rule without the line `# pstack-cc defaults: 1` was written by upstream pstack, so its values are not choices made here. Show the user its values, replace them and its budget with these defaults, and tell the user which ones you replaced.

### 3. Budget, map, and confirm

**(a) Ask for a budget.** Prefer AskUserQuestion over free text. Offer these three options with these exact labels, and name the current budget when the rule records one. With no rule, say that `medium` matches the skill defaults.

- `large — high reasoning`
- `medium — medium reasoning`
- `small — low reasoning`

**(b) Apply it.** Build the working table from the skill defaults, and on a re-run keep any role you changed by model, list, or `inherit`. Each role has a target effort, which is its default's effort moved by the budget. `medium` keeps it, `large` raises it one step, and `small` lowers it one step, on the ladder `low` < `medium` < `high`. No role runs above `high` or below `low`, so a target at either end of the ladder stays there. Most defaults are at `medium`, and each budget label names where those land. Set the effort of every real value in the role, panel entries included, to the role's target. If the `Agent` tool does not take that effort, use the highest one it takes at or below the target, else mark the role as needing a choice. `inherit` does not change. So `large` turns `opus medium` into `opus high` and leaves `opus high` where it is, and `small` turns them into `opus low` and `opus medium`.

**(c) Show the roles and confirm.** Show every role with its model and effort, marking any real value not in the detected set as needing a choice. Also list each line step 2 dropped and each value it replaced. Ask whether to accept as-is or change specific roles, offering the detected models at `high` or below plus `inherit` (this role runs on the parent session's model and effort) as the options. Leave Fable out of the options, and write it only when the user names it. Prefer AskUserQuestion over free text. For panel roles (`arena runners`, `interrogate reviewers`) the value is a list, and one subagent runs per entry, `inherit` entries included, so the list length sets the count. `arena cross-judge pool` and `final review` are also lists, but one judge runs. It is the first entry whose model is not the author's model, so order the list by preference. An `inherit` value never judges. `swarm workers` is the default model for every worker unless a race or comparison assigns another model per arm.

### 4. Validate

Every real value written must be in the detected set and at `high` or below. `inherit` always passes. If a chosen real value is not available, stop and ask again.

### 5. Write the rule

Write the project's `.claude/rules/pstack-models.md` as plain Markdown with no frontmatter, in the shape of [`rules/pstack-models.md`](../../rules/pstack-models.md): its comment lines, starting with `# Higher effort is not better by default. Use high only for review, security and design.`, the `# pstack-cc defaults: 1` line, a `# budget` line with the chosen label and the effort that label names, such as `# budget: large (high)`, and one line per role, using the same labels poteto-mode uses. At the default budget with no changed roles, the result is that file exactly. Overwrite the whole file so re-runs stay idempotent. Never put the role lines in `CLAUDE.md` or `AGENTS.md`, and never write `~/.claude/rules/pstack-models.md`. If the user agreed at step 2, delete `~/.claude/rules/pstack-models.md` now.

### 6. Confirm

Tell the user the rule was written, its path, and that it applies to new sessions in this project only. Re-running this skill in a project updates that project's rule. Suggest committing it: a session started in a worktree reads only what that branch holds, so an uncommitted rule is missing there and those sessions fall back to the defaults.

### 7. Offer a verification skill (optional)

Check whether the project has a way to drive the real app for proof (a `verify-*` skill, or an existing harness). If not, offer once: "want a project-local verification skill, so agents can drive the app the way a user does and prove changes work? I can generate one with /pstack-cc:create-verification-skill." On yes, run the [**create-verification-skill**](../create-verification-skill/SKILL.md) skill. On no, move on without pushing.

### 8. Offer a formal verification skill (optional)

Check whether the project already has a formal verification skill (a project skill that runs a model checker, a proof, or another verifier against the code). If not, offer once: "want a formal verification skill, so agents can prove a key property of your code holds in every case in scope, not only the cases tests reach? I can generate one with /pstack-cc:create-formal-verification-skill." On yes, run the [**create-formal-verification-skill**](../create-formal-verification-skill/SKILL.md) skill. On no, move on without pushing.
