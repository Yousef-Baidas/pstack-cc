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
| `automations/`, `assets/`, `README.md` | `pstack/` |
| `skills/deslop/`, `skills/control-ui/`, `skills/control-cli/` (added in a later phase) | `cursor-team-kit/skills/` |
| `.claude-plugin/plugin.json` | `harness/pstack/claude-code/.claude-plugin/plugin.json`, rewritten for the fork |
| `LICENSE` (first notice) | `pstack/LICENSE` |
| `NOTICES` (license text) | `cursor-team-kit/LICENSE` |

Everything else was written for pstack-cc.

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
git diff --no-index /tmp/pstack-upstream/pstack/automations automations
git diff --no-index /tmp/pstack-upstream/pstack/assets assets
git diff --no-index /tmp/pstack-upstream/pstack/README.md README.md
```

Add `--stat` for a summary. The vendored cursor-team-kit skills show up as added files in the `skills` diff; once they are in, compare them with their own source:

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

2. On a new branch with a clean working tree, fetch the recorded upstream commit into this repo, then apply the changes as three-way merges. The first `git apply` covers the generated tree, the second the parts taken from `pstack/`:

   ```sh
   git fetch /tmp/pstack-upstream 67f6abcbeaa4b549c30f7fd7074424b3f747dcab
   git -C /tmp/pstack-upstream diff --binary --full-index --relative=harness/pstack/claude-code 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- harness/pstack/claude-code/agents harness/pstack/claude-code/skills harness/pstack/claude-code/docs ':!harness/pstack/claude-code/docs/guide/07-overnight.md' | git apply --3way --allow-empty
   git -C /tmp/pstack-upstream diff --binary --full-index --relative=pstack 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- pstack/automations pstack/assets pstack/README.md pstack/docs/guide/07-overnight.md | git apply --3way --allow-empty
   ```

   Once the cursor-team-kit skills are in, a third command covers them:

   ```sh
   git -C /tmp/pstack-upstream diff --binary --full-index --relative=cursor-team-kit 67f6abcbeaa4b549c30f7fd7074424b3f747dcab origin/main -- cursor-team-kit/skills/deslop cursor-team-kit/skills/control-ui cursor-team-kit/skills/control-cli | git apply --3way --allow-empty
   ```

   A three-way merge needs the unmodified upstream files from the recorded commit. This repo's history doesn't keep them all, because a pull commits the merged versions of files the port changed. The fetch copies them into this repo's object store without changing any branch. Where both sides changed the same lines, git leaves conflict markers and exits with status 1; run the remaining commands anyway. `git status` lists those files.

3. Resolve conflicts, keep the Claude Code names, and copy any change to `pstack/LICENSE` or `cursor-team-kit/LICENSE` into `LICENSE` or `NOTICES`.
4. Run `claude plugin validate .`.
5. Replace the commit and version at the top of this file, and the commit in its commands, with the new ones. This prints the commit:

   ```sh
   git -C /tmp/pstack-upstream rev-parse origin/main
   ```
