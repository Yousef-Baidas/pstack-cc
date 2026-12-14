---
name: setup-benny
description: Configure Benny and prepare its triage and reproduce automations. Use when installing Benny or changing its Slack, tracker, repository, routing, control, model, or budget settings.
disable-model-invocation: true
---

# Set up Benny

Benny ships as a dormant automation pack inside pstack-cc. The plugin manifest exposes only pstack's normal skill root; this file and the two operational files are not slash skills.

The human enters setup by pointing Claude Code at the pack's `FOR_AGENTS.md`. Section 1 copies the whole pack into the target repository. After it, continue from the copy at `.claude/automations/benny/skills/setup-benny/SKILL.md`.

Benny needs external configuration, a connected Slack MCP server, and one or two live automations: triage, and reproduce once the user has turned it on. Run setup in an interactive session in the target repository, where the human can answer.

Do not start, schedule or restart an automation until the user explicitly asks. Never put a secret value in pack files, prompts, or committed configuration.

## 1. Copy the pack and find pstack's skills

Do this before asking for Benny configuration.

Ask which repository will run the automations. The source pack is the directory containing `FOR_AGENTS.md`. The destination is `<target-repository>/.claude/automations/benny/`.

Merge the entire source pack into the destination, except `scripts/scripts.test.ts`:

1. Create the destination when it is absent.
2. Copy every source file to the same relative path, with its executable bit.
3. Preserve destination-only files. Never delete unrelated files during install or refresh.
4. Keep user-owned configuration, feature maps, and routing maps outside the destination. Never overwrite them. On an update, compare `start` and both settings files in `.claude/benny/` with the new templates, show the user what is missing, and add it only with their agreement. A `start` without `reproduce_runs_in` still starts the reproduce role anywhere: tell the user, offer to add the line, empty, with the check that reads it, and have them stop a running `benny-reproduce` with `claude stop <id>` and remove its scheduler entry.
5. When an existing source-managed file differs, inspect the diff and merge without discarding local edits. If ownership is ambiguous, stop and ask before replacing it.
6. Verify that the destination contains `FOR_AGENTS.md`, this setup file, both operational files, their references, `references/wakes.md`, the agents, the scripts, and the templates.

If this session started from the copy in the target destination, nothing is copied. For an update that is the wrong source: stop, find the plugin folder as described below, and start again from `automations/benny/FOR_AGENTS.md` in it. Otherwise treat the copy as complete and run the same verification before continuing.

Copy `../../agents/benny-reader.md` and `../../agents/benny-coder.md` to `<target-repository>/.claude/agents/`, where Claude Code finds them.

Find the pstack-cc plugin folder: `readFromFolder` for `pstack-cc` in `claude plugin list --json`, `installPath` when it has none, or the folder the user loads it from. Put its absolute path in `pstack.root`. Verify that `<pstack.root>/skills/<name>/SKILL.md` exists for each of these:

- `why`
- `tdd`
- `unslop`
- `principle-separate-before-serializing-shared-state`
- `principle-minimize-reader-load`
- `principle-guard-the-context-window`
- `principle-sequence-verifiable-units`
- `principle-fix-root-causes`
- `principle-prove-it-works`

If any is missing, stop and explain the failure. An installed plugin's folder changes with its version, so tell the user to check `pstack.root` after an update.

The Benny files are read directly from `.claude/automations/benny/`. Do not add that directory to a plugin manifest or expect its `SKILL.md` files to appear in the slash-skill list.

## 2. Adapt the configuration

Create these user-owned copies in `<target-repository>/.claude/benny/`. These are configuration files, not pack files.

| Copy | From |
| --- | --- |
| `configuration.yaml` | `../../templates/configuration.example.yaml` |
| `triage.settings.json` | `../../templates/triage.settings.example.json` |
| `reproduce.settings.json` | `../../templates/reproduce.settings.example.json` |
| `start`, executable | `../../templates/start.example.sh` |
| `feature-map.md` | `../reproduce-and-fix-issues/references/feature-map.example.md` |
| `routing.md`, optional | `../triage-issue-reports/references/routing.example.md` |
| `tracker.md` | written in section 4 |

Fill one feature-map section for every user-facing feature the automation may reproduce. Keep it at the user point of view. Do not freeze implementation details or current code paths in the map.

Do not edit the copied examples. Pack refreshes may update source-managed files after conflict review, but they must never touch the user-owned copies.

Paths in `configuration.yaml` that start with `.claude/` are relative to the target repository's main checkout, also in the reproduce role's worktree. `state.directory`, `pstack.root` and everything in the settings files and `start` are absolute paths in the one place, machine and account, where both roles run.

### The reproduce role is off

`reproduce_runs_in` in `.claude/benny/start` is empty, and `start reproduce` refuses until the user writes `container`, `vm` or `separate-user` there. Leave it empty. Never fill it in on your own judgment, also when this session looks like it runs in a container: nothing can detect a separate account for certain, so it is the user's statement. Tell the user that the role is off, and that "before you turn on reproduce" in `../../README.md` says how to turn it on.

While it is empty, set up triage only:

- Do not create `reproduce.settings.json` or `feature-map.md`, and leave the `control` block of the configuration as it is. Still put `control.artifact_directory` in `start`.
- Skip what sections 3 and 4 ask for the reproduce role alone, all of section 6, "Contain the reproduce role" in section 7, and every check, test wake and start of that role.
- Where a step names both settings files or both roles, do it for triage.

Once the user has filled it in, run setup again in that place and do the skipped steps. Do the next part first only when the paths in `.claude/benny/` are another place's.

### Move Benny to another place

Both roles move, because they share `.claude/benny/` and its absolute paths. Do not run `start` here before step 3 is done.

1. Have the user confirm that both roles are stopped in the old place with `claude stop <id>` and that their scheduler entries are gone. Do not go on before that.
2. Choose this place's `state.directory` and `control.artifact_directory`, and find `pstack.root` as section 1 says. A separate account on the same computer needs an artifact directory of its own: `start` refuses one that belongs to another user.
3. The old values hold no `{{...}}` any more. Replace the old checkout path, `pstack.root`, `state.directory`, artifact directory and, when `git remote get-url origin` prints another one here, remote URL everywhere in `start`, both settings files, `configuration.yaml` and `tracker.md`, and check `.mcp.json` for paths of the old place. A settings file that does not exist yet comes from its template. Then search all of these for each old path: nothing may be left.
4. If the connected Slack server posts as another account here, update `slack.triage_identity_user_id`. Tell the user that reports the old account triaged are then never reproduced: its verdicts no longer count, and with the copied state triage does not repeat them.
5. Ask whether the user copied the old state, as "before you turn on reproduce" in `../../README.md` says. If so, check that the new `state.directory` has the old `triage` folder, if the old place had one, and that this user can write there, and leave `slack.start_after_ts` as it is. If not, set `slack.start_after_ts` to the timestamp of the newest message in the channel, and tell the user that Benny will leave every older report alone, also unfinished ones.
6. Have the user commit and push the result before section 8. Tell them not to start either role in the old place again.

## 3. Fill the required choices

Ask for or confirm:

- Source Slack channel ID
- Optional operations or status channel ID
- Repository URL and default branch
- The Slack user ID that the connected server posts as, for `slack.triage_identity_user_id`
- Issue tracker type, team, project, labels, and intake status
- Optional routing map path
- Control skill path, required for reproduce
- User-facing feature-map path, required for reproduce
- Status emoji strings
- Pull request URL format
- Wake interval, lookback, and effort budgets
- Models for triage, reproduce, readers, code work, and media review

The default models are `opus medium` for triage, reproduce and code, `sonnet low` for readers, and `sonnet medium` for media review, because its answer decides whether a fix may start. The triage and reproduce models are set in `start`, the rest in `configuration.yaml`.

The source channel, triage identity, repository, and tracker adapter must be explicit, and for reproduce also the control skill and feature map. Fail setup if any required value stays ambiguous.

## 4. Connect Slack and the tracker

Any Slack MCP server works if it can read a channel's history, read a thread, and reply in a thread. Read the server's own setup page before giving the user a command. Slack's hosted server is described at https://docs.slack.dev/ai/slack-mcp-server/connect-to-claude; a workspace admin has to approve it. With the client ID and callback port from that page, the user runs this in the target repository:

```bash
claude mcp add --transport http --scope project --client-id <client id> --callback-port <port> slack https://mcp.slack.com/mcp
```

Project scope matters. It writes `.mcp.json`, which a wake loads. Servers you added for yourself are not loaded, and `disableClaudeAiConnectors` in both settings files keeps claude.ai connectors such as mail and calendar out. Then the user opens `claude` in the repository, approves the server, and signs in from `/mcp` or with `claude mcp login slack`. The token stays with Claude Code. A server started from a command takes its token from the environment, so write `${NAME}` in `.mcp.json`, never the value, and remember that a background session gets only `PATH` from the shell. Such a server also runs outside the sandbox, in the reproduce role's worktree, where a pull request's files may be checked out. Prefer a hosted server. Otherwise its command must read no configuration from the current folder: `bun` needs `--cwd=/ --no-env-file --config=/dev/null` and an absolute script path, and `npx` or `uvx` should be replaced by the installed program's absolute path.

Read the tool names from the server. Do not guess them. Print the ones a wake really gets:

```bash
claude -p --model haiku --setting-sources project --settings '{"enabledMcpjsonServers":["slack"],"disableClaudeAiConnectors":true}' --permission-mode dontAsk --output-format stream-json --verbose "Reply with OK." < /dev/null | bun --cwd=/ --no-env-file --config=/dev/null -e 'for (const line of (await Bun.stdin.text()).trim().split("\n")) { const m = JSON.parse(line); if (m.subtype === "init") console.log(m.mcp_servers, m.tools.filter((t) => t.startsWith("mcp__"))); }'
```

From that list and each tool's description and inputs, fill:

- `slack.read_tools`: channel history, thread read, and, when offered, file read. Nothing else: no search, no direct messages.
- `slack.post_tools`: the one tool that replies in a thread.
- `slack.operations_edit_tool`: the tool that edits a message, when there is one and an operations channel is configured.
- `{{CHANNEL_INPUT}}` and `{{THREAD_INPUT}}` in the settings files: the posting tool's own names for its channel and parent-timestamp inputs.

If the server cannot reply in a thread, or cannot read a thread's replies with their author IDs, stop. If it cannot read files, triage says which attachments it could not read.

Set up the tracker the same way: a project-scope MCP server, added to `enabledMcpjsonServers` in both settings files, or a command-line tool such as `gh issue`. Write `tracker.md`: one line for each operation in section 6 of `../triage-issue-reports/SKILL.md`, naming the exact tool or command. If one is missing, say so there; triage fails closed for that write.

The reproduce role only reads issues, and its sandbox gives commands no network and no login:

- **GitHub Issues of this repository:** name `scripts/repo ... issue <number>` in `tracker.md` as that role's read command. It is already allowed, runs outside the sandbox, and can only read this repository's issues. Never allow or exclude `gh issue` itself: `--repo` reaches other repositories.
- **An MCP server:** it runs outside the sandbox. Allow only its read tool.
- **Another command-line tool:** allow its exact read subcommand and add the same pattern to `sandbox.excludedCommands`. First check that no flag of that subcommand writes, runs a program, or picks another project. If one does, use an MCP server instead.

The reproduce role also needs `gh` signed in with permission to open a pull request, `user.name` and `user.email` in the account's or the repository's git config, and the configured control skill.

## 5. Prepare the routing map

If the user wants reroutes or owner pings:

1. Copy `../triage-issue-reports/references/routing.example.md` to `.claude/benny/routing.md`.
2. Replace every placeholder with public or organization-local values.
3. Keep owner pings off by default.
4. Allow a ping only for a configured feature owner or a confirmed likely regression author.

If no routing map is configured, set `routing.map_path` to `""`. Triage may classify a report but must not guess a destination or owner.

## 6. Verify the control adapter

Skip this section while `reproduce_runs_in` is empty.

Read `../reproduce-and-fix-issues/references/control-adapter.md` and the user's completed feature map.

Confirm that the skill at `control.skill_path` can:

- Bring up the target app
- Navigate every mapped feature through the real UI
- Exercise mapped states through declared adapter actions
- Inspect state without forcing the result
- Capture screenshots
- Start and stop a recording
- Clean up its processes and temporary data

If any capability is missing, leave the reproduce automation disabled. It must fail closed rather than claim a reproduction it did not perform.

## 7. Prepare the live automations

### Limit what a wake may do

Replace every `{{...}}` in the two settings files and in `start`:

| Placeholder | Value |
| --- | --- |
| `{{REPO}}` | absolute path of the main checkout, as `pwd -P` prints it there: the sandbox may not protect a path that goes through a link |
| `{{PSTACK_ROOT}}` | `pstack.root` |
| `{{STATE_DIRECTORY}}` | `state.directory` |
| `{{ARTIFACT_DIRECTORY}}` | `control.artifact_directory` |
| `{{DEFAULT_BRANCH}}` | `repository.default_branch` |
| `{{REMOTE_URL}}` | what `git remote get-url origin` prints, after checking that it is `repository.url` |
| `{{SLACK_READ_TOOL}}` | one allow entry for each of `slack.read_tools` |
| `{{SLACK_POST_TOOL}}` | the tool in `slack.post_tools`, in the allow list and as the hook's matcher |
| `{{TRACKER_TOOL}}` | one allow entry for each tool or command in `tracker.md`; for reproduce, only reading an issue, and no entry at all with `scripts/repo` |
| `{{SOURCE_CHANNEL_ID}}`, `{{OPERATIONS_CHANNEL_ID}}` | the two channel IDs; with no operations channel, delete `--operations` and its value |
| `{{CHANNEL_INPUT}}`, `{{THREAD_INPUT}}` | from section 4 |
| `{{CONTROL_COMMAND}}`, `{{TEST_COMMAND}}` | one `Bash(<command> *)` entry for each command the control skill and the repository's checks run |

The example paths begin with one slash of their own, so `Read(/{{REPO}}/...)` becomes `Read(//home/you/...)`, which is how a rule names an absolute path. When `branch_prefix` is not `benny/`, change it in the two `scripts/repo` entries too. When `slack.mcp_server` is not `slack`, change `enabledMcpjsonServers` too. When `slack.operations_edit_tool` is set, allow it in the reproduce file and give it a second hook entry with the same command.

Keep the lists narrow. Never use a bare `Bash`, a whole-server rule such as `mcp__slack__*`, or `bypassPermissions`. Never allow the reproduce role `gh` or a git command that writes: it does what it needs of them through `scripts/repo`. A wake loads the project's own `.claude/settings.json` too, so read its `permissions.allow` and hooks with the user, and name anything that would let a wake post, merge or deploy.

Both roles read `../../templates/triage-automation-prompt.md` or `../../templates/reproduce-automation-prompt.md` from the copied pack on every wake. `start` passes the path, so nothing is pasted into a session. Read `../../FOR_AGENTS.md` to check that the finished configuration matches the user's intent.

### Contain the reproduce role

Skip this part while `reproduce_runs_in` is empty.

It runs the app and the tests with its own edits, and can run a pull request's code, as the user who started it. A Slack report can set that off. Tell the user so in plain words, and read them "before you turn on reproduce" in `../../README.md`. Ask the user to confirm that the role will run in the place `reproduce_runs_in` names. If it will not, have them empty the setting, and treat the role as off.

The sandbox stays on in addition. `reproduce.settings.json` turns on Claude Code's Bash sandbox, with no network and without the `gh` login. Check it with the user:

- On Linux it needs `bubblewrap` and `socat`. List them if they are missing; do not install them. `failIfUnavailable` keeps the role from starting without it. In an unprivileged container `bubblewrap` can't start by itself: read https://code.claude.com/docs/en/sandboxing#bubblewrap-fails-to-start-inside-a-container with the user before setting `sandbox.enableWeakerNestedSandbox`.
- Run the setup check in `../reproduce-and-fix-issues/references/control-adapter.md` with the filled settings file, not only in this session. On Linux each command has its own loopback network, so a server started by one command can't be reached from the next. The control skill must start and drive the app in one command.
- Add a host to `sandbox.network.allowedDomains` or a folder to `sandbox.filesystem.allowWrite` only when the app needs it. A command can send anything it can read to a listed host, so never list `github.com`.
- Add `~`-paths of other credentials on this machine to `sandbox.credentials.files`, and variables that hold one to `sandbox.credentials.envVars`. The GitHub tokens are already there.
- Keep `{{REPO}}/.git` in `sandbox.filesystem.denyWrite`. `scripts/repo` runs outside the sandbox and trusts what is in there. `.git` must be a folder in the main checkout. Prove it in the setup check: there, the sandboxed test command run on a throwaway test that writes `.git/benny-probe` in the main checkout must fail with a read-only file system.
- If the repository uses Git LFS or another git filter, tell the user that benny sees those files unfiltered and won't commit them.
- Never put the control or test command in `excludedCommands`. If the app can't run in the sandbox, have the user empty `reproduce_runs_in` and run triage alone.

Also have the user protect the default branch on GitHub, with no bypass for the account benny uses.

### Check it

1. No `{{` is left in `.claude/benny/`, and no placeholder in `configuration.yaml`, except in `control` while reproduce is off.
2. Both settings files parse as JSON and `configuration.yaml` as YAML.
3. `state.directory`, `control.artifact_directory`, `pstack.root`, the remote URL, the channel IDs and the tool names are the same everywhere they appear.
4. `.claude/benny/start` with no argument prints its usage. While `reproduce_runs_in` is empty, `.claude/benny/start reproduce` refuses and names that setting.
5. For reproduce, the `scripts/repo` line from the allow list, with `prs test` in place of its `*`, prints a JSON list when the user agrees to run it. If `gh` rejects the address, the remote uses an SSH alias: use the plain GitHub URL for `{{REMOTE_URL}}`.

### Get approval

Show the user the source channel, the operations channel, the Slack account that will post, and what each role may do. Ask for explicit approval to post replies in that channel. When `reproduce_runs_in` is filled in, ask separately whether to run the reproduce role, after the user has heard what its code can reach there. Benny never merges, deploys, or messages anywhere else, and this approval covers nothing else.

On a first install, then set `slack.start_after_ts` to the timestamp of the newest message in the channel, so older reports are left alone. On a later run leave it, except as "Move Benny to another place" says.

### Choose how each role runs

- **Default:** `.claude/benny/start triage`, and `.claude/benny/start reproduce` once it is on. Each is a background session running `/loop`. The user runs them again after a reboot and every 30 days, when a loop expires.
- **Scheduler:** `.claude/benny/start <role> --once` from a systemd timer, launchd or cron that the user sets up. Use it when benny must come back after a reboot without anyone, or when each wake should start with a fresh context.

Never run both forms of one role.

### Existing automations

Do not create duplicates. When Benny moves to another place, follow "Move Benny to another place" in section 2 instead. Otherwise finish validation, then have the user stop the running session with `claude stop <id>` and start it again. `state.directory` keeps what was already handled. Never reset `slack.start_after_ts` to an earlier value unless the user wants older reports triaged.

## 8. Test thread safety

Use a test channel or a harmless test report.

Before testing, confirm that `.claude/automations/benny/`, `.claude/agents/benny-reader.md`, `.claude/agents/benny-coder.md`, `.mcp.json` and `.claude/benny/` are committed on the default branch and pushed, because the reproduce worktree starts from there. Check with `git ls-files`: a global ignore file can keep `.mcp.json` out of a commit without a word. If any check fails, stop. Tell the user that the automation cannot be enabled yet.

Run `.claude/benny/start triage --once`. When `reproduce_runs_in` is filled in, then run `.claude/benny/start reproduce --once`. Run both in the container, virtual machine or account that the setting stands for. Verify, leaving out 3 and 4 while reproduce is off:

1. Triage stores the root timestamp and posts exactly one verdict as a reply.
2. The verdict contains one configured marker.
3. Reproduce accepts the marker only from the configured triage identity.
4. Reproduce keeps the same immutable source coordinates.
5. No source-channel root message appears.
6. A delegated worker cannot use any Slack write action.
7. Missing coordinates, a deleted parent, or a failed preflight produces no post and no tracker issue.
8. A second `start triage --once` posts nothing new.
9. `permission_denials` in the JSON output names nothing a wake needs.

Enable normal traffic for a role only after every check for it passes.
