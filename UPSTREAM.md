# Upstream

pstack-cc is a port of [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan.

| | |
| --- | --- |
| Repository | https://github.com/cursor/plugins |
| Commit | `67f6abcbeaa4b549c30f7fd7074424b3f747dcab` |
| pstack version | 0.15.51 |

## Where each part comes from

| pstack-cc | Upstream path |
| --- | --- |
| `agents/`, `skills/`, `docs/` (except the rows below) | `harness/pstack/claude-code/`, the Claude Code tree pstack generates |
| `docs/guide/07-overnight.md` | `pstack/docs/guide/07-overnight.md` |
| `skills/poteto-mode/references/review-bot-triage.md` | `skills/poteto-mode/references/bugbot-triage.md` in the generated tree, renamed |
| `automations/`, `assets/`, `README.md` | `pstack/` |
| `skills/deslop/`, `skills/control-ui/`, `skills/control-cli/` | `cursor-team-kit/skills/` |
| `.claude-plugin/plugin.json` | `harness/pstack/claude-code/.claude-plugin/plugin.json`, rewritten for the fork |
| `LICENSE` (first notice) | `pstack/LICENSE` |
| `NOTICES` (license text) | `cursor-team-kit/LICENSE` |

Everything else was written for pstack-cc. That includes `skills/create-skill/`, `hooks/` and `scripts/`, with one exception: `scripts/check-no-cursor-terms` takes its term list from `TERMS` in upstream's `scripts/generate-pstack-harness-trees.mjs`. It also includes the new files inside ported folders that the next section lists.

One upstream file is left out on purpose: `docs/harness/claude-code.md`, the adapter that maps Cursor names to Claude Code. pstack-cc writes the Claude Code names into the skills and docs instead, so the line that tells a skill to read the adapter is gone too.

## Where the port diverges most

Most ported files differ from upstream only in names and models. These were rewritten or extended to run on Claude Code, so expect conflicts here. Keep pstack-cc's mechanism and carry over what the upstream change is for.

| File | What pstack-cc has instead |
| --- | --- |
| `skills/poteto-mode/playbooks/autonomous-run.md`, `autopilot-full.md`, `autopilot-stack.md`, `shipping.md` | Background sessions for the root, owners and verifiers, started and tracked with `scripts/pstack-run`; a done check; `/loop` prompts that name a file by path |
| `skills/poteto-mode/playbooks/pause-safely.md`, `session-pickup.md` | Steps to pause and pick up those sessions |
| `skills/figure-it-out/SKILL.md` | Phase C sends unattended runs to the Autonomous run playbook for their setup and finish |
| `skills/poteto-mode/SKILL.md`, `worker.md` | When to use a background session, where `pstack-run` is, and the model table |
| `skills/poteto-mode/scripts/worktree-audit.sh` | Reads Claude Code transcripts and marks what it can't read as unknown; `worktree-audit.test.ts` is new |
| `skills/poteto-mode/scripts/watch-pr/`, `bootstrap.ts` | `watch-pr` is a shell wrapper that starts Bun in its own folder, so a project's `tsconfig.json`, `jsconfig.json`, `bunfig.toml` or `.env` can't change what runs. Upstream's `watch-pr` is now `watch-pr.ts`. `bootstrap.ts` installs the packages in a temporary folder, so a project that lists this one as a workspace can't change them. `launcher.test.ts` is new |
| `skills/make-bot-ui/SKILL.md` | A local server that starts one `claude -p` run for each click, in place of the webhook; `template/` is new |
| `automations/benny/` | Polling wakes in place of Slack triggers. `agents/`, `scripts/`, `references/wakes.md`, `templates/start.example.sh` and the two `templates/*.settings.example.json` files are new; setup and both operational skills changed most |
| `.claude-plugin/plugin.json` | The `router` option, which `hooks/session-start.sh` reads |
| `README.md`, `docs/guide/07-overnight.md`, `skills/poteto-help/` | How to keep poteto-mode on and leave a run in the background |

## Get the upstream source

Run every command on this page from the root of the pstack-cc repo.

```sh
git clone https://github.com/cursor/plugins /tmp/pstack-upstream
git -C /tmp/pstack-upstream checkout 67f6abcbeaa4b549c30f7fd7074424b3f747dcab
```

## Diff against upstream

With the commit above checked out, these show what the port changed. `git diff --no-index` exits with status 1 when it finds differences.

```sh
git diff --no-index /tmp/pstack-upstream/harness/pstack/claude-code/agents agents
git diff --no-index /tmp/pstack-upstream/harness/pstack/claude-code/skills skills
git diff --no-index /tmp/pstack-upstream/harness/pstack/claude-code/docs docs
git diff --no-index /tmp/pstack-upstream/pstack/docs/guide/07-overnight.md docs/guide/07-overnight.md
git diff --no-index /tmp/pstack-upstream/harness/pstack/claude-code/skills/poteto-mode/references/bugbot-triage.md skills/poteto-mode/references/review-bot-triage.md
git diff --no-index /tmp/pstack-upstream/pstack/automations automations
git diff --no-index /tmp/pstack-upstream/pstack/assets assets
git diff --no-index /tmp/pstack-upstream/pstack/README.md README.md
```

Add `--stat` for a summary. The `docs` diff always shows `harness/claude-code.md` as deleted, and the `skills` diff can show the triage file as one deleted and one added. The vendored cursor-team-kit skills show up as added files in the `skills` diff, so compare them with their own source:

```sh
git diff --no-index /tmp/pstack-upstream/cursor-team-kit/skills/deslop skills/deslop
git diff --no-index /tmp/pstack-upstream/cursor-team-kit/skills/control-ui skills/control-ui
git diff --no-index /tmp/pstack-upstream/cursor-team-kit/skills/control-cli skills/control-cli
```

## Pull later changes

1. Fetch, then see what changed upstream since the recorded commit:

   ```sh
   git -C /tmp/pstack-upstream fetch origin
   git -C /tmp/pstack-upstream log --oneline 67f6abcbeaa4b549c30f7fd7074424b3f747dcab..origin/main -- harness/pstack/claude-code pstack cursor-team-kit/skills/deslop cursor-team-kit/skills/control-ui cursor-team-kit/skills/control-cli cursor-team-kit/LICENSE
   git -C /tmp/pstack-upstream diff --stat 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- harness/pstack/claude-code pstack cursor-team-kit/skills/deslop cursor-team-kit/skills/control-ui cursor-team-kit/skills/control-cli cursor-team-kit/LICENSE
   ```

2. On a new branch with a clean working tree, fetch the recorded upstream commit into this repo, then apply the changes as three-way merges. The first `git apply` covers the generated tree, without the adapter and the renamed triage file. The second applies the triage file's changes under its new name. The third covers the parts taken from `pstack/`, and the fourth covers the cursor-team-kit skills:

   ```sh
   git fetch /tmp/pstack-upstream 67f6abcbeaa4b549c30f7fd7074424b3f747dcab
   git -C /tmp/pstack-upstream diff --binary --full-index --relative=harness/pstack/claude-code 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- harness/pstack/claude-code/agents harness/pstack/claude-code/skills harness/pstack/claude-code/docs ':!harness/pstack/claude-code/docs/guide/07-overnight.md' ':!harness/pstack/claude-code/docs/harness' ':!harness/pstack/claude-code/skills/poteto-mode/references/bugbot-triage.md' | git apply --3way --allow-empty
   git -C /tmp/pstack-upstream diff --binary --full-index --relative=harness/pstack/claude-code 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- harness/pstack/claude-code/skills/poteto-mode/references/bugbot-triage.md | sed -E '/^(diff --git|---|\+\+\+) /s/bugbot-triage/review-bot-triage/g' | git apply --3way --allow-empty
   git -C /tmp/pstack-upstream diff --binary --full-index --relative=pstack 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- pstack/automations pstack/assets pstack/README.md pstack/docs/guide/07-overnight.md | git apply --3way --allow-empty
   git -C /tmp/pstack-upstream diff --binary --full-index --relative=cursor-team-kit 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- cursor-team-kit/skills/deslop cursor-team-kit/skills/control-ui cursor-team-kit/skills/control-cli | git apply --3way --allow-empty
   ```

   A three-way merge needs the unmodified upstream files from the recorded commit. This repo's history doesn't keep them all, because a pull commits the merged versions of files the port changed. The fetch copies them into this repo's object store without changing any branch. Where both sides changed the same lines, git leaves conflict markers and exits with status 1; run the remaining commands anyway. `git status` lists those files.

3. Read what changed in the adapter. No command above applies it, so write any new mapping into the skills and docs it affects:

   ```sh
   git -C /tmp/pstack-upstream diff 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- pstack/docs/harness/claude-code.md
   ```

4. Resolve conflicts, keep the Claude Code names, and delete the adapter line from any new skill. Point new links to `bugbot-triage.md` at `review-bot-triage.md`. Copy any change to `pstack/LICENSE` or `cursor-team-kit/LICENSE` into `LICENSE` or `NOTICES`.
5. Refresh the term list. Copy any new or changed entry into `TERMS` in `scripts/check-no-cursor-terms`, except for names this port keeps:

   ```sh
   git -C /tmp/pstack-upstream diff 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- scripts/generate-pstack-harness-trees.mjs
   ```

6. Run `claude plugin validate .`, `scripts/check-no-cursor-terms --strict`, `bun test scripts/pstack-run.test.ts`, `bun test automations/benny/scripts` and, in `skills/poteto-mode/scripts`, `bun install --frozen-lockfile`, `bun run test` and `bun run typecheck`.
7. Replace the commit and version at the top of this file, and the commit in its commands, with the new ones. This prints the commit:

   ```sh
   git -C /tmp/pstack-upstream rev-parse origin/main
   ```
