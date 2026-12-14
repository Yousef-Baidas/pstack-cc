# benny

benny gives you two claude code automations for slack issue reports. one triages each report. the other reproduces confirmed bugs and may prepare a small draft fix. the second one is [off by default](#before-you-turn-on-reproduce).

the files in this directory are dormant setup and automation sources. they do not appear as slash skills.

## how it runs

slack can't start claude code, so each role polls your channel on this machine. every pass is a **wake**: find the reports that still need this role, handle them, stop.

| | how | use it when |
| --- | --- | --- |
| **default** | `.claude/benny/start triage` starts a background session running `/loop 5m` | the machine stays on. nothing else to install, and wakes of a role never overlap |
| scheduler | `.claude/benny/start triage --once` runs one `claude -p` wake and exits | you already use systemd timers, launchd or cron, want benny back after a reboot without you, or want a fresh context for each wake |

`reproduce` takes the same two forms once you have turned it on. pick one form per role. run both roles in the same place, as the same user: `.claude/benny/` is committed and holds absolute paths, so it fits one place only.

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
7. send a harmless test report, run one `--once` wake of triage, and of reproduce if you turned it on. verify every source-channel post stays in the original thread. then start the roles you tested.

## keep it running

- **check:** `claude agents` lists `benny-triage`, and `benny-reproduce` if you run it. `claude logs <id>` shows what the last wakes did.
- **stop:** `claude stop <id>`, or remove the scheduler entry.
- **after a reboot, or every 30 days:** a `/loop` ends at both. run `.claude/benny/start triage` again, and `.claude/benny/start reproduce` if you turned it on. reports posted in between are picked up, up to `budgets.lookback_hours` back.
- **after a pstack-cc update:** the plugin folder may have moved, so put its new path in `pstack.root`, in `configuration.yaml` and in the settings files. then open `claude` in the target repository and point it at `<pstack.root>/automations/benny/FOR_AGENTS.md`, the one in the updated plugin folder. the copy in this repository is the old pack, and setup started from it updates nothing. setup never overwrites `.claude/benny/`, so compare `start` and the settings files there with `<pstack.root>/automations/benny/templates/` and copy over what changed. then stop each role that is running, with `claude stop <id>`, before you start it again: `start` refuses while the old session is up.
- **if your `start` has no `reproduce_runs_in` line:** it is from before reproduce was off by default, and it still starts that role without asking. stop `benny-reproduce` with `claude stop <id>` and remove its scheduler entry. copy the `reproduce_runs_in` line and the check that reads it from `<pstack.root>/automations/benny/templates/start.example.sh`, and leave the value empty until you have done what the next section says.
- **leftovers:** what an interrupted run left in the worktree is moved to `.git/benny/left/` in the main checkout. nothing ever cleans that folder up. delete what you don't need.
- **twice on the same report:** can't happen through a restart or overlap. [`wakes.md`](./references/wakes.md) explains the claims. finished reports are remembered in `state.directory`; you may delete entries older than the lookback. a move to another machine or account has to take them along, as the next section says.

when a scheduler starts `--once` while that role is still running, `start` skips the wake and exits 0. without `--once` it exits 1. both print what is running: the session id, or the process id during a `--once` wake. give the scheduler a `PATH` with `claude`, `bun`, `git` and `gh` on it.

## before you turn on reproduce

triage only reads. **reproduce is off by default, because it runs code on the machine it is on, as the user who started it.** it edits the repository and then runs your app and tests with those edits, and it can check out and run a pull request. the report that sets this off can come from anyone who can post in the channel. whatever that account can read, change or reach, that code could too. the sandbox below limits this, but only its author has tested its latest rules.

to turn it on, you need a container, a virtual machine or a separate user account that holds only this repository, what [benny needs](#what-you-need), pstack-cc, and credentials made for benny. both roles run there, because they share `.claude/benny/`. turning it on means setting `reproduce_runs_in` in `.claude/benny/start` to `container`, `vm` or `separate-user`. with anything else, `start reproduce` refuses, with or without `--once`.

- **first install:** run setup in that place. it sets up triage and makes `start`. then fill in the line and run setup again for the rest.
- **benny already lives in such a place:** fill in the line and run setup again.
- **benny lives somewhere else:** move both roles.
  1. in the old place, stop both with `claude stop <id>` and remove their scheduler entries.
  2. in the new place, get a checkout with your `.claude/benny/` in it and fill in the line. don't run `start` there until setup has replaced the old paths.
  3. copy what was already handled, or benny handles it again. in bash, as a user who can read the old folder and write the new one, with the old `state.directory` for `OLD` and the new one for `NEW`:

     ```bash
     mkdir -p NEW && for s in triage reproduce fix follow-up; do if [ -d OLD/$s ]; then cp -a OLD/$s NEW/; fi; done
     ```

     the new user must own the copies. if you can't copy them, tell setup: benny then leaves every older report alone, finished or not.
  4. run setup there, commit and push `.claude/benny/` through your normal review, then test and start both roles. don't start either in the old place again: the paths are now wrong there.

the setting is your word. benny can't tell for certain where it runs, so nothing checks it, and setup never fills it in for you. `start` is committed, so other checkouts get the value too: run it only in the place you made for benny.

- **the sandbox stays on as well.** it doesn't replace any of the places above. keep the [bash sandbox](https://code.claude.com/docs/en/sandboxing) that the reproduce settings turn on. commands can then write only in the worktree, the artifact folder and temporary folders, reach no network host you haven't listed, and not read your ssh keys, `gh` login or github token variables. it needs `bubblewrap` and `socat` on linux, and the role won't start without it. anthropic says it is not a security boundary: most other files stay readable, and excluded commands run outside it.
- **what the sandbox leaves open:** the files in the `benny-reproduce` worktree are whatever the last test run made of them. test runs can't write to `.git`, because the reproduce settings deny it. keep that entry: [`repo`](./scripts/repo), which runs outside the sandbox, trusts what is in there. `repo` runs no hook, filter or nested repository from the worktree. your own git has no such care, so don't run git, your editor or a build in that worktree. ignored files, such as installed dependencies, and the contents of submodules stay from one report to the next, so one test run can affect a later one.
- **in an unprivileged container** on linux, `bubblewrap` can't start by itself. claude code's `sandbox.enableWeakerNestedSandbox` setting gets around that and shows sandboxed commands more about the container's processes. [anthropic says](https://code.claude.com/docs/en/sandboxing#bubblewrap-fails-to-start-inside-a-container) to use it only when the container itself is the isolation you need.
- if your app can't run in the sandbox, or you have none of these places, run triage alone. it works without the second role. don't turn the sandbox off.

protect your default branch on github, with required reviews and no bypass for the account benny uses. the rules below are checks on command text, not a wall, and only github can refuse a push for certain.

## limits

- a wake runs with `--permission-mode dontAsk`: what the settings file doesn't allow is refused. permissions are never bypassed, and your own user-level allow rules and claude.ai connectors are not loaded.
- a hook, [`slack-guard`](./scripts/slack-guard), refuses every post except a reply in a source-channel thread or a post in the operations channel, and any post that would notify a whole channel or group.
- benny's commits are unsigned, and it refuses files that need a git filter. git lfs files stay pointers in its worktree.
- benny opens draft pull requests only. it never merges, deploys or messages anyone anywhere else. the reproduce role reaches git's remote and github only through [`repo`](./scripts/repo), which can read, fetch, and open a draft from benny's own branch; `git push` and `gh` are refused.
- not tested yet: real slack and github, a full run from repro to fix, the background `/loop` form, and macos. the sandbox rules were tested only by their author.
- with slack's own server benny posts as the account that signed in. use a separate slack account for benny if its replies should not look like yours.
