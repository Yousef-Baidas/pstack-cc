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

- claude code 2.1.341 or later, `git` 2.31 or later with a `user.name` and `user.email` in its config, `gh` signed in, [bun](https://bun.sh) 1.3.3 or later, and a `ps` that knows `-o lstart` (procps on linux; busybox's doesn't)
- a slack mcp server that can read channel history, read a thread and reply in a thread
- an issue tracker claude code can reach, through its own mcp server or a command-line tool such as `gh`
- for the second role, a control skill that can drive your app. [`control-adapter.md`](./skills/reproduce-and-fix-issues/references/control-adapter.md) says what it must do

## set it up

1. open `claude` in the target repository, accept the trust dialog, and point it at [`FOR_AGENTS.md`](./FOR_AGENTS.md).
2. let setup merge this directory, without its tests, into the target at `.claude/automations/benny/`. it must preserve destination-only files and review conflicts instead of overwriting local edits.
3. connect the slack server when setup asks. setup reads the tool names from the server.
4. fill in your own configuration with setup. it lives outside the copied pack, in `.claude/benny/`.
5. approve posting to your channel when setup asks. until then benny posts nothing.
6. commit `.claude/automations/benny/`, `.claude/agents/benny-*.md`, `.claude/benny/` and `.mcp.json` to the default branch through your normal review, and keep the checkout on a branch that has them.
7. send a harmless test report, run one `--once` wake of each role, and verify every source-channel post stays in the original thread. then start both roles.

## keep it running

- **check:** `claude agents` lists `benny-triage` and `benny-reproduce`. `claude logs <id>` shows what the last wakes did.
- **stop:** `claude stop <id>`, or remove the scheduler entry.
- **after a reboot, or every 30 days:** a `/loop` ends at both. run `.claude/benny/start triage` and `.claude/benny/start reproduce` again. reports posted in between are picked up, up to `budgets.lookback_hours` back.
- **after a pstack-cc update:** check that `pstack.root` still exists, in `configuration.yaml` and both settings files. run setup again to update the copied pack. setup never overwrites `.claude/benny/`, so compare `start` and both settings files there with the new [`templates`](./templates/) and copy over what changed. then start both roles again.
- **leftovers:** what an interrupted run left in the worktree is moved to `.git/benny/left/` in the main checkout. nothing ever cleans that folder up. delete what you don't need.
- **twice on the same report:** can't happen through a restart or overlap. [`wakes.md`](./references/wakes.md) explains the claims. finished reports are remembered in `state.directory`; you may delete entries older than the lookback.

when a scheduler starts `--once` while that role is still running, `start` skips the wake and exits 0. without `--once` it exits 1. both print what is running: the session id, or the process id during a `--once` wake. give the scheduler a `PATH` with `claude`, `bun`, `git` and `gh` on it.

## before you turn on reproduce

triage only reads. **reproduce runs code on this machine as you.** it edits the repository and then runs your app and tests with those edits, and it can check out and run a pull request. the report that sets this off can come from anyone who can post in the channel. whatever your account can read, change or reach, that code could too.

- **best:** run the reproduce role in a virtual machine or container, or under a separate user account, that holds only this repository and credentials made for benny.
- **at least:** keep the [bash sandbox](https://code.claude.com/docs/en/sandboxing) that the reproduce settings turn on. commands can then write only in the worktree, the artifact folder and temporary folders, reach no network host you haven't listed, and not read your ssh keys, `gh` login or github token variables. it needs `bubblewrap` and `socat` on linux, and the role won't start without it. anthropic says it is not a security boundary: most other files stay readable, and excluded commands run outside it.
- **what the sandbox leaves open:** the files in the `benny-reproduce` worktree are whatever the last test run made of them. test runs can't write to `.git`, because the reproduce settings deny it. keep that entry: [`repo`](./scripts/repo), which runs outside the sandbox, trusts what is in there. `repo` runs no hook, filter or nested repository from the worktree. your own git has no such care, so don't run git, your editor or a build in that worktree. ignored files, such as installed dependencies, and the contents of submodules stay from one report to the next, so one test run can affect a later one.
- if your app can't run in the sandbox, use a separate machine or user. don't just turn the sandbox off.
- if neither is acceptable, run triage alone. it works without the second role.

protect your default branch on github, with required reviews and no bypass for the account benny uses. the rules below are checks on command text, not a wall, and only github can refuse a push for certain.

## limits

- a wake runs with `--permission-mode dontAsk`: what the settings file doesn't allow is refused. permissions are never bypassed, and your own user-level allow rules and claude.ai connectors are not loaded.
- a hook, [`slack-guard`](./scripts/slack-guard), refuses every post except a reply in a source-channel thread or a post in the operations channel, and any post that would notify a whole channel or group.
- benny's commits are unsigned, and it refuses files that need a git filter. git lfs files stay pointers in its worktree.
- benny opens draft pull requests only. it never merges, deploys or messages anyone anywhere else. the reproduce role reaches git's remote and github only through [`repo`](./scripts/repo), which can read, fetch, and open a draft from benny's own branch; `git push` and `gh` are refused.
- not tested yet: real slack and github, a full run from repro to fix, the background `/loop` form, and macos. the sandbox rules were tested only by their author.
- with slack's own server benny posts as the account that signed in. use a separate slack account for benny if its replies should not look like yours.
