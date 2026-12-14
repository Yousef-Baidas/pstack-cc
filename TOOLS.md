# Tools

The free tools pstack-cc uses, what needs each one, and its license. **Apart from the cases below, pstack-cc installs none of them; the operator does.**

Four places install something, or tell the agent to, so know about them first:

- `skills/poteto-mode/scripts/bootstrap.ts` runs `bun install --frozen-lockfile` in a temporary folder and copies the packages into its own folder on the first `watch-pr` run, and again whenever `package.json` or `bun.lock` changes.
- `skills/statechart/scripts/run.ts` and `lean/run.ts` ask mise to install TLC, Java or Lean when they can't find them.
- `skills/statechart/references/render.md` tells the agent to install `pele@1.9.0` from npm, once, outside the repo.
- The `statechart` render tests run `npm install` into `~/.cache/statechart`.

Names such as `control-ui` are skills; type one as `/pstack-cc:control-ui`. [UPSTREAM.md](./UPSTREAM.md) says where each part comes from. `create-skill` checks a skill with `claude plugin validate`, which comes with Claude Code. `make-bot-ui` needs Claude Code 2.1.259 or later, `scripts/pstack-run` 2.1.332 or later, overnight runs 2.1.281 or later, and benny 2.1.341 or later. Before 2.1.330 a `/loop` lasts 7 days instead of 30.

"Required" means the skill or script can't do its job without the tool. Paths are relative to the repo root; `playbooks/` is short for `skills/poteto-mode/playbooks/`. Commands every Linux or macOS system has (bash, awk, curl, `top`, `df`) are left out, except `ps`, because benny needs an option some versions lack.

## Git and pull requests

| Tool | Needed by | Required? | Version | License |
| --- | --- | --- | --- | --- |
| git | see the list below | Required | none pinned | [GPL-2.0-only](https://github.com/git/git/blob/master/COPYING) |
| git | `worktree-audit.sh` | Required; the script stops when git is older | 2.36 or newer | as above |
| git | `scripts/pstack-run`, `poteto-agent` | Required | 2.31 or newer, for `git rev-parse --path-format` | as above |
| git | `automations/benny/`, for its reproduce role | Required, with `user.name` and `user.email` set | 2.31 or newer, for configuration from environment variables | as above |
| GitHub CLI (`gh`) | see the list below | Required | none pinned | [MIT](https://github.com/cli/cli/blob/trunk/LICENSE) |
| GitHub CLI (`gh`) | `worktree-audit.sh` | Required, logged in, when the repo has a remote; see below the list | none pinned | as above |
| jq | `worktree-audit.sh` | Required; see below the list | none pinned | [MIT](https://github.com/jqlang/jq/blob/master/COPYING), with some bundled code under other permissive terms |
| ripgrep (`rg`) | `worktree-audit.sh` | Required; see below the list. It searches the transcripts in `~/.claude/projects/`, or in `projects/` under `CLAUDE_CONFIG_DIR` when that is set | none pinned | [MIT OR Unlicense](https://github.com/BurntSushi/ripgrep/blob/master/COPYING) |

Many of these never name the command; they say "commit", "diff against main" or "read the PR".

- **git and `gh`**
  - Scripts: `watch-pr`, `worktree-audit.sh`.
  - Playbooks: Authoring a skill, Autonomous run, Autopilot-full, Autopilot-stack, Babysit, Bug fix, Feature, Hillclimb, Opening a PR, Perf issue, Refactoring, Shipping, Visual parity.
  - Skills: `automate-me`, `blast-radius`, `correct`, `interrogate`, `maintain-verification-skill`, `recall`, `why`.
  - Automations: benny, to check for existing fixes and open draft PRs. Its reproduce role can't run `gh` itself. It goes through `automations/benny/scripts/repo`, which runs outside the sandbox and uses your signed-in `gh`. The script refuses to fetch an unmerged PR from a fork; a person has to run that one. [Benny's README](./automations/benny/README.md#limits) has the rest.
- **git only**
  - Scripts: `scripts/check-no-cursor-terms`, which lists the repo's files with `git ls-files`, and `scripts/pstack-run`, which checks branches, commits and worktrees.
  - Agents: `poteto-agent`, to check out the branch or commit its brief names.
  - Playbooks: Pause safely, Session pickup, Worktree cleanup.
  - Skills: `arena`, `create-formal-verification-skill`, `deslop`, `figure-it-out`, `maintain-formal-verification-skill`, `no-comments` with the `comment-sicko` agent, `no-prose`, `swarm`.
  - Any skill that starts subagents: git makes the worktree for a worker that edits files, and `git status` checks that a read-only one changed nothing.
- **`gh` only**
  - Skills: `ketchup` and `ketchup-video`, to check PR and CI state.

`worktree-audit.sh` stops when git is older than 2.36. It does not stop when `gh`, `jq` or `rg` is missing, or when it can't read a transcript, a path or the worktree itself. If that leaves it unable to tell whether a worktree is safe to delete, it marks it `unknown, check by hand`, never `safe`, and prints the cause to stderr.

## Runtimes

| Tool | Needed by | Required? | Version | License |
| --- | --- | --- | --- | --- |
| Bun | `skills/poteto-mode/scripts/` (`bootstrap.ts`, `watch-pr`), so the Babysit playbook | Required | none pinned | [MIT](https://github.com/oven-sh/bun/blob/main/LICENSE.md); includes LGPL-2 parts |
| Bun | `scripts/pstack-run`, so the Autopilot and Shipping playbooks' background sessions and the done check | Required. Without Bun on `PATH`, the Stop hook (`hooks/stop.sh`) skips the done check and says so, and a session that `pstack-run` started is refused every command and edit | 1.3.3 or newer, for [`--no-env-file`](https://bun.com/blog/bun-v1.3.3#no-env-file) | as above |
| Bun | the `pstack-run` test, `bun test scripts/pstack-run.test.ts` | Required for that test only, with git | 1.3.3 or newer, as above | as above |
| Bun | `automations/benny/`: its `start` script, the `slack-guard` hook and one setup command | Required | 1.3.3 or newer, as above | as above |
| `ps` that knows `-o lstart` | `automations/benny/`, for its `start` script | Required. Small container images often lack it, and BusyBox's `ps` doesn't know the option. On Linux, install procps | none pinned | [procps: GPL-2.0-or-later and LGPL-2.1-or-later](https://gitlab.com/procps-ng/procps/-/blob/master/COPYING) |
| Bun | the benny script tests, `bun test automations/benny/scripts` | Required for those tests only | 1.3.3 or newer, as above | as above |
| Bun or Node.js | `make-bot-ui`, to run `server.mjs`, which uses no packages | One of the two | none pinned | as above, [Node: MIT](https://github.com/nodejs/node/blob/main/LICENSE) |
| Bun | the `worktree-audit.sh` test, `bun test worktree-audit` in `skills/poteto-mode/scripts/` | Required for that test only, with git, `jq` and `rg` | none pinned | as above |
| Node.js, Bun or Deno | `skills/statechart/scripts/statechart` | One of the three | Node 22.18 to 22.x or 23.6+, Bun 1.1.5+, Deno 2.0+ | [Node: MIT](https://github.com/nodejs/node/blob/main/LICENSE), [Deno: MIT](https://github.com/denoland/deno/blob/main/LICENSE.md) |
| Node.js | `scripts/check-no-cursor-terms`, the check for leftover upstream names | Required for that check only | none pinned | as above |
| Node.js | `control-cli`, as a pseudo-terminal script or a runtime inspector | Optional: one of tmux, Python, Node or Expect for the terminal; Node or Bun for the inspector | none pinned | as above |
| Node.js | `control-ui`, to run its Playwright scripts | Optional: the repo's own browser tooling comes first | none pinned | as above |
| Node.js | `benchmark-checklist`, for `node --cpu-prof` | Optional: one of the profilers it names as examples | none pinned | as above |
| Node.js and npm | `statechart` tests | Required for the tests only | Node as for `statechart` | Node as above, [npm: Artistic-2.0](https://github.com/npm/cli/blob/latest/LICENSE) |

### npm packages

| Package | Needed by | Required? | Version | License |
| --- | --- | --- | --- | --- |
| commander | `watch-pr/cli.ts` | Required | 14.0.0 | [MIT](https://github.com/tj/commander.js/blob/master/LICENSE) |
| typescript | `watch-pr` type check | Development only, but `bootstrap.ts` installs it | 7.0.2 in `bun.lock` | [Apache-2.0](https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt) |
| bun-types | `watch-pr` type check | Development only, but `bootstrap.ts` installs it | 1.3.14 in `bun.lock` | [MIT](https://registry.npmjs.org/bun-types/1.3.14) |
| @types/node, undici-types | pulled in by bun-types | Development only | 26.1.2 and 8.3.0 in `bun.lock` | [MIT](https://github.com/DefinitelyTyped/DefinitelyTyped/blob/master/LICENSE), [MIT](https://github.com/nodejs/undici/blob/main/LICENSE) |
| pele | `skills/statechart/references/render.md`, and the `statechart` render tests | Optional: only to turn a chart into an SVG | 1.9.0 | [MIT](https://github.com/obsidianmd/pele/blob/main/LICENSE) |
| fast-check | `statechart` tests | Tests only | 4.5.3 | [MIT](https://github.com/dubzzz/fast-check/blob/main/LICENSE) |
| mermaid, jsdom | `statechart` render tests | Tests only | 11.16.0 and 26.1.0 | [MIT](https://github.com/mermaid-js/mermaid/blob/develop/LICENSE), [MIT](https://github.com/jsdom/jsdom/blob/main/LICENSE.txt) |

`statechart`, `teach` and `ketchup` write Mermaid as text, which needs no package.

## Driving apps and terminals

| Tool | Needed by | Required? | Version | License |
| --- | --- | --- | --- | --- |
| Playwright, over the Chrome DevTools Protocol for Electron and Chromium apps | `control-ui`, `create-verification-skill` | Optional: both use the repo's own browser tooling first | none pinned | [Apache-2.0](https://github.com/microsoft/playwright/blob/main/LICENSE) |
| tmux | `control-cli`, `create-verification-skill` | Optional: one of tmux, Python, Node or Expect | 3.2 or newer for `control-cli`'s Node inspector sample | [ISC](https://github.com/tmux/tmux/blob/master/COPYING) |
| Python 3 | `control-cli` pseudo-terminal script | Optional, as above | none pinned | [PSF-2.0](https://github.com/python/cpython/blob/main/LICENSE) |
| Expect | `control-cli`, `create-verification-skill` | Optional, as above | none pinned | [Public domain](https://github.com/tcltk-depot/expect/blob/main/license.terms) (no SPDX id) |
| asciinema | `control-cli` terminal demos | Optional: only when a demo is asked for | none pinned | [GPL-3.0-or-later](https://github.com/asciinema/asciinema/blob/develop/Cargo.toml) |

## Sandbox

| Tool | Needed by | Required? | Version | License |
| --- | --- | --- | --- | --- |
| bubblewrap (Linux) | `automations/benny/`, for the Bash sandbox its reproduce role runs in | Required on Linux for that role, which is off by default and won't start without it; triage doesn't need it | none pinned | [LGPL-2.0-or-later](https://github.com/containers/bubblewrap/blob/main/COPYING) |
| socat (Linux) | as above | as above | none pinned | [GPL-2.0-only](http://www.dest-unreach.org/socat/) |

## Video

| Tool | Needed by | Required? | Version | License |
| --- | --- | --- | --- | --- |
| ffmpeg | `ketchup-video` | The skill needs some video renderer and names none; ffmpeg is this project's choice | none pinned | [LGPL-2.1-or-later](https://github.com/FFmpeg/FFmpeg/blob/master/LICENSE.md); GPL-2.0-or-later when built with `--enable-gpl` |

## Formal verification

| Tool | Needed by | Required? | Version | License |
| --- | --- | --- | --- | --- |
| TLA+ tools (TLC, SANY) | `statechart` on `.tla` files; the default checker in `create-formal-verification-skill` | Required for TLA+ | 1.7.4 through mise, or your own jar in `TLA2TOOLS` | [MIT](https://github.com/tlaplus/tlaplus/blob/v1.7.4/LICENSE) |
| Java | runs TLC | Required for TLA+ | Temurin 25 through mise; 11 or later with `TLA2TOOLS` | [GPL-2.0-only WITH Classpath-exception-2.0](https://github.com/adoptium/jdk25u/blob/master/LICENSE) |
| Lean 4, with Lake | `statechart` on `.lean` files | Required for Lean | exactly v4.34.1 | [Apache-2.0](https://github.com/leanprover/lean4/blob/v4.34.1/LICENSE) |
| mise | `statechart`, to find or install the three above | Optional if you set `TLA2TOOLS` and have Java, and have Lean on `PATH` or in `LEAN_SYSROOT` | none pinned | [MIT](https://github.com/jdx/mise/blob/main/LICENSE) |
| elan | another way to install Lean, named in `statechart`'s error message | Optional | none pinned | [MIT OR Apache-2.0](https://github.com/leanprover/elan/blob/master/Cargo.toml) |

`create-formal-verification-skill` and `maintain-formal-verification-skill` pin no tool. They use whichever checker suits the repo.

## Measuring and tracing

All optional. `benchmark-checklist` names the profilers as examples.

| Tool | Needed by | License |
| --- | --- | --- |
| SQLite | playbooks Perf issue, Trace forensics | [Public domain](https://www.sqlite.org/copyright.html) |
| perf (Linux) | `benchmark-checklist` | [GPL-2.0-only](https://github.com/torvalds/linux/blob/master/COPYING) |
| py-spy | `benchmark-checklist` | [MIT](https://github.com/benfred/py-spy/blob/master/LICENSE) |
| strace (Linux) | `benchmark-checklist` | [LGPL-2.1-or-later](https://github.com/strace/strace/blob/master/COPYING) |
| pidstat, from sysstat (Linux) | `benchmark-checklist` | [GPL-2.0-or-later](https://github.com/sysstat/sysstat/blob/master/pidstat.c) |

## Network

| Tool | Needed by | Required? | Version | License |
| --- | --- | --- | --- | --- |
| Tailscale client | `make-bot-ui` | Optional: only to reach the page from another device, which is off until the operator turns it on. The operator installs it and logs in | none pinned | [BSD-3-Clause](https://github.com/tailscale/tailscale/blob/main/LICENSE); the macOS, iOS and Windows GUI wrappers are [not open source](https://github.com/tailscale/tailscale#other-clients) |
| Headscale | `make-bot-ui`, as a self-hosted replacement for Tailscale's hosted control server | Optional; the skill names it as the open-source choice | none pinned | [BSD-3-Clause](https://github.com/juanfont/headscale/blob/main/LICENSE) |

## Not open source

| Service or tool | Needed by | Required? | Terms |
| --- | --- | --- | --- |
| Slack | `automations/benny/` | Required | Proprietary service with a [free plan](https://slack.com/help/articles/115002422943-Usage-limits-for-free-workspaces) that shows only the last 90 days of messages and limits the number of apps |
| A Slack MCP server | `automations/benny/` | Required; the operator picks one that can read a channel's history, read a thread and reply in a thread | Depends on the server. Setup gives the command for [Slack's hosted one](https://docs.slack.dev/ai/slack-mcp-server/), which a workspace admin has to approve. Start a local server that runs on Bun with `--cwd=/` and the other flags [setup](./automations/benny/skills/setup-benny/SKILL.md) gives, so it reads no configuration from the folder it starts in |
| `xcrun simctl`, from Apple's Xcode | Worktree cleanup playbook | Optional: only to clear iOS simulators on a Mac | Proprietary, under [Apple's Xcode agreement](https://www.apple.com/legal/sla/docs/xcode.pdf) |
| An issue tracker | `automations/benny/` | Required; the operator picks it. Claude Code reaches it through an MCP server or a command-line tool such as `gh`. The reproduce role reads this repository's GitHub issues through `scripts/repo` instead. A local MCP server on Bun needs the same flags as the Slack one | Depends on the tracker |
