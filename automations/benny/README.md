# benny

benny gives you two claude code automations for slack issue reports. one triages each report. the other reproduces confirmed bugs and may prepare a small draft fix.

the files in this directory are dormant setup and automation sources. they do not appear as slash skills.

## how it runs

slack can't start claude code, so each role polls your channel on this machine. every pass is a **wake**: find the reports that still need this role, handle them, stop.

| | how | use it when |
| --- | --- | --- |
| **default** | `.claude/benny/start triage` starts a background session running `/loop 5m` | the machine stays on. nothing else to install, and wakes of a role never overlap |
| scheduler | `.claude/benny/start triage --once` runs one `claude -p` wake and exits | you already use systemd timers, launchd or cron, want benny back after a reboot without you, or want a fresh context for each wake |

`reproduce` takes the same two forms. pick one form per role and run each role on one machine.

an idle wake still costs a model call every five minutes. raise `wake` in `.claude/benny/start` if that is too much.

## what you need

- claude code 2.1.295 or later, `git`, `gh` signed in, and [bun](https://bun.sh)
- a slack mcp server that can read channel history, read a thread and reply in a thread
- an issue tracker claude code can reach, through its own mcp server or a command-line tool such as `gh`
- for the second role, a control skill that can drive your app. [`control-adapter.md`](./skills/reproduce-and-fix-issues/references/control-adapter.md) says what it must do

## set it up

1. open `claude` in the target repository, accept the trust dialog, and point it at [`FOR_AGENTS.md`](./FOR_AGENTS.md).
2. let setup merge this whole directory into the target at `.claude/automations/benny/`. it must preserve destination-only files and review conflicts instead of overwriting local edits.
3. connect the slack server when setup asks. setup reads the tool names from the server.
4. fill in your own configuration with setup. it lives outside the copied pack, in `.claude/benny/`:

| file | from |
| --- | --- |
| `configuration.yaml` | [`configuration.example.yaml`](./templates/configuration.example.yaml) |
| `triage.settings.json` | [`triage.settings.example.json`](./templates/triage.settings.example.json), what a triage wake may do |
| `reproduce.settings.json` | [`reproduce.settings.example.json`](./templates/reproduce.settings.example.json), what a reproduce wake may do |
| `start` | [`start.example.sh`](./templates/start.example.sh) |
| `tracker.md` | you and setup write it |
| `feature-map.md` | [`feature-map.example.md`](./skills/reproduce-and-fix-issues/references/feature-map.example.md) |
| `routing.md`, optional | [`routing.example.md`](./skills/triage-issue-reports/references/routing.example.md) |

5. approve posting to your channel when setup asks. until then benny posts nothing.
6. commit `.claude/automations/benny/`, `.claude/agents/benny-*.md`, `.claude/benny/` and `.mcp.json` to the default branch through your normal review, and keep the checkout on a branch that has them.
7. send a harmless test report, run one `--once` wake of each role, and verify every source-channel post stays in the original thread. then start both roles.

## keep it running

- **check:** `claude agents` lists `benny-triage` and `benny-reproduce`. `claude logs <id>` shows what the last wakes did.
- **stop:** `claude stop <id>`, or remove the scheduler entry.
- **after a reboot, or every 30 days:** a `/loop` ends at both. run `.claude/benny/start triage` and `.claude/benny/start reproduce` again. reports posted in between are picked up, up to `budgets.lookback_hours` back.
- **after a pstack-cc update:** check that `pstack.root` still exists, in `configuration.yaml` and both settings files.
- **twice on the same report:** can't happen through a restart or overlap. [`wakes.md`](./references/wakes.md) explains the claims. finished reports are remembered in `state.directory`; you may delete entries older than the lookback.

cron can start a wake while the last one runs. with `flock` installed `start --once` skips that wake; without it, use launchd or a systemd timer, which never overlap. give the scheduler a `PATH` with `claude`, `bun`, `git` and `gh` on it.

## limits

- a wake runs with `--permission-mode dontAsk`: what the settings file doesn't allow is refused. permissions are never bypassed, and your own user-level allow rules are not loaded.
- a hook, [`slack-guard`](./scripts/slack-guard), refuses every post except a reply in a source-channel thread or a post in the operations channel.
- benny opens draft pull requests only. it never merges, deploys or messages anyone anywhere else. allow rules match command text, so they are not a wall: protect your default branch on github too.
- with slack's own server benny posts as the account that signed in. use a separate slack account for benny if its replies should not look like yours.
