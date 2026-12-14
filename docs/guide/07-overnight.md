# Run work while you sleep

This is the payoff for everything before it. An agent you can trust to verify its own work is an agent you can leave alone with a hard task. What makes that safe isn't hope. It's a checkable finish condition, an isolated worktree, and a decision log you audit in the morning.

![She waves goodnight from the door while robots keep the factory running, one updating a DECISION LOG wall board under a BUILD LOOP ACTIVE sign.](./images/overnight.jpg)

## Earn the trust before the loop

A loop you don't trust just produces unchecked work faster, and the mess compounds with every iteration. Before you leave one running, check that it has earned it:

- You've done the task once by hand, or watched an agent do it, so you know what good looks like.
- The agent has the tools and signals you'd use yourself: the verification skill, the profiler, the logs.
- Every stage proves its work and can stop the line when the work misses the bar.
- You've read a few transcripts and turned the repeated failures into tools, skills, or checks.

Make the loop autonomous only after all four hold. Until then, run it while you watch.

## The overnight contract

A good handoff has the goal, the finish condition, permissions, and an escape hatch. It doesn't need to be long:

```text
/pstack-cc:poteto-mode im going to bed. migrate every caller to the new parser in a fresh worktree off <base>.
done means zero old callers, all parser fixtures pass, old api deleted.
keep a decision log. don't ask me before committing.
/loop until done. if you're truly stuck after a few hours, stop and write up why.
```

Walk through what each line buys you:

- "im going to bed" is a session override. The agent stops asking and keeps going.
- "done means..." turns the goal into checks every iteration can run.
- "fresh worktree off `<base>`" keeps the run from colliding with anything else you have open.
- "don't ask me before committing" pre-answers the permission the agent would otherwise block on.
- `/loop` is Claude Code's built-in wake mechanism, not a pstack skill. The [Autonomous run playbook](../../skills/poteto-mode/playbooks/autonomous-run.md) uses it to re-check the finish condition on events or a heartbeat.
- The escape hatch lets it stop at a genuine dead end and write up why, which beats eight hours of creative goal reinterpretation.

Because you'll review this work after stepping away, `/pstack-cc:poteto-mode` routes it through [`/pstack-cc:figure-it-out`](../../skills/figure-it-out/SKILL.md), which designs the run's phases before any code and wires in the decision log.

To stop a run on purpose, tell the agent to pause, or that you're about to go offline or restart Claude Code. The [Pause safely playbook](../../skills/poteto-mode/playbooks/pause-safely.md) finishes or backs out of the current step, commits a work-in-progress checkpoint, and writes a resume note. A fresh chat picks the work up from that note through the Session pickup playbook. Saying "keep going" never triggers a pause.

## Before you leave

A `/loop` fires only while its session runs. An ordinary session ends with its terminal, so you'd have to leave the terminal open. A background session doesn't need one.

This port's background `/loop` run was tested live from start to finish, but only for ten minutes, started with `claude --bg` instead of `/bg`, and without a reboot, so watch a short one before you trust it with a night. Use Claude Code 2.1.281 or later, the first version where `claude --bg` checks that you trust the folder. A queue of PRs needs 2.1.332 or later, the first version that runs every hook `pstack-run` sets. Before 2.1.330, a loop lasts 7 days instead of 30.

1. **Trust the folder.** Open `claude` in the repository once and accept the trust dialog. Claude Code won't start a background session in a folder you haven't trusted.
2. **Pick a permission mode.** Nobody is there to answer a prompt, so one prompt can hold the run until morning. Start in a mode that fits the work, such as auto mode (`claude --permission-mode auto`). Never pick one that bypasses permissions. For a queue of PRs, name the mode the PR owners get too, because each owner is a session of its own.
3. **Send the contract, then type `/bg`.** The session moves to the background and keeps its permission mode and its loop. If a monitor is already running, `/bg` asks first and then stops it, so tell the session to start it again. This session is the root of the run.
4. **Leave the computer on and awake.** You can close the terminal.

After `/bg`, the root sets itself a done check, one command that passes only when your finish condition is true. The check belongs to one session id, and `/bg` and `/clear` each start a new one, so a check set before either is dropped. If one was already set in the same folder, the new session gets a one-line reminder that it didn't carry over and how to set it again. The reminder doesn't need the `router` option. When the root tries to finish, a hook runs that command and sends the root back to work with the output if it fails. The command has 540 seconds, and running out counts as a failure. The hook isn't a guarantee: after eight blocks in a row with no tool call between them, Claude Code ends the turn anyway. The hook needs [Bun](https://bun.sh) 1.3.3 or later. Between turns the root can wait, and these wake it:

- The `/loop` heartbeat. An hourly one can come up to 30 minutes late.
- A watcher on an event, such as CI finishing.
- A PR owner or verifier that ends its turn, gets stuck on a prompt, or sits idle for 5 minutes without ending its turn, for example after a refused permission prompt.
- Your reply.

A shutdown or reboot stops every session, and nothing starts again by itself. Run `claude agents`, select the root, and reply to it:

```text
the computer restarted. continue the run.
```

The root starts its loop again if it's gone and continues its owners. Reply to the root only, because it restarts the rest. The same goes for calling a run off: tell the root, because `claude stop` on the root leaves its owners running.

Every background session uses your quota like a session you sit in front of. A queue runs an owner and a verifier for each PR, so ten PRs can reach your limit long before morning. Start with a short queue.

## What the loop does all night

```mermaid
flowchart TD
    A[Check the finish condition] --> B[Make the smallest justified change]
    B --> C[Verify against the real artifact]
    C --> D{Progress?}
    D -->|Yes| E[Commit]
    D -->|No| F[Discard]
    E --> G[Log one decision row]
    F --> G
    G --> A
```

One change, one check, one log row, every iteration. Changes that didn't help get discarded, not left to ride. A plateau means pivot, not stop, and the finish condition never quietly relaxes to declare victory.

## The morning audit

Start with the sessions. This lists them all, with the ones that need you at the top:

```bash
claude agents
```

If the run started PR owners, ask the root for `pstack-run status`, or run `scripts/pstack-run status` from the plugin's folder while you're in the repository. `claude plugin list --json` prints that folder as `readFromFolder` when you added the plugin by path, otherwise as `installPath`. You get each owner and verifier with its branch, its state, and its worktree. Their logs and decision trails are in `.audit/` in the repository's main checkout. What `pstack-run` needs to continue a session is in `~/.local/state/pstack-cc/` (or under `$XDG_STATE_HOME`). Keep that folder while a run is going, because a session without its file there can't be continued. Nothing cleans it up for you. Those files hold each session's permission mode, so the owners and verifiers are refused edits there and commands that name the folder. A command that reaches the folder without naming it can get past that. `pstack-run --help` says what else does.

[`/pstack-cc:show-me-your-work`](../../skills/show-me-your-work/SKILL.md) is what makes the run reviewable. Each row records the time, phase, decision, reason, an evidence pointer, and the result, in a TSV at `decisions.tsv` (or `.audit/<task-slug>.tsv` when several runs share a directory). It stays local by default. Commit it when the work is ambitious enough that a reviewer needs the trail to trust the result.

When you're back, ask for the run in review form:

```text
/pstack-cc:show-me-your-work catch me up on what you did last night
```

Before the skill hands back its summary, it spawns a reviewer with a fresh context, on a different model from the one that did the work, to read the trail and the transcript, and the reply ends with an Attention section listing what deserves your scrutiny. Read that section first, then the log rows it points at. You're auditing decisions, not re-reading the whole night.

For a quick status instead of an audit, run [`/pstack-cc:ketchup`](../../skills/ketchup/SKILL.md) in the chat that ran the work. It reads only, and tells you in plain words what changed since your last message, with the screenshots and small diagrams the work produced. Then it lists each call waiting on you, such as a merge, an approval, or a choice between options, with its pick, the evidence, and the risk, so you can decide from the reply alone.

## When the night holds a queue, not a task

The contract above drives one task to one finish condition. Some nights hold more, a queue of independent changes or a whole program. Two playbooks and one skill scale the same trust up.

[Autopilot-full](../../skills/poteto-mode/playbooks/autopilot-full.md) runs a queue of independent PRs to merged. Each PR gets one owner, a background session in its own worktree, that carries it from build through merge, and no owner merges on its own verdict. A swarm of fresh verifiers checks the owner's code-ready head. A later rebase or minor fix gets one fresh verifier, and only new behavior or a large new diff calls the full swarm again. Only a clean verdict on the patch that merges authorizes the merge:

```text
/pstack-cc:poteto-mode full autopilot on this queue. each item is independent. i want them merged by morning.
```

[Autopilot-stack](../../skills/poteto-mode/playbooks/autopilot-stack.md) is Autopilot-full without the merge. You wake up to verified PRs, each with its verdict, and you review and land them yourself. A PR stacks only on a PR it builds on. Pick it over Autopilot-full when you want your own eyes on the work before anything merges:

```text
/pstack-cc:poteto-mode autopilot these five changes, but don't merge. i'll land them in the morning.
```

A whole program, such as a migration across many packages, has no playbook of its own. `/pstack-cc:poteto-mode` routes large or cross-cutting work to [`/pstack-cc:figure-it-out`](../../skills/figure-it-out/SKILL.md), which designs one rigorous run for it:

```text
/pstack-cc:poteto-mode migrate every package to the new store. own it until each one is converted and merged. i'll check in twice a day.
```

## Run many projects in parallel

Give each body of work its own Claude Code session, such as a feature, a migration, a perf push, or a tech-debt cleanup. Start each one in its own terminal and worktree:

```bash
claude --worktree <name>
```

Treat that session as a coordinator. It doesn't write code. It directs subagents, which work in worktrees of their own. Start your prompts to it with `/pstack-cc:poteto-mode`, and the subagents it spawns follow the playbooks. Each agent it starts reads [`worker.md`](../../skills/poteto-mode/worker.md) first, so workers hold to the kickoff's bar, decide reversible calls instead of asking you, and open PRs ready for review.

A few habits help:

- Several sessions can run side by side. Type `/bg` in each one, or leave its terminal open until it finishes, because an ordinary session stops when its terminal closes.
- Load the related chats first with [`/pstack-cc:recall`](../../skills/recall/SKILL.md), finished ones included. They become context for the coordinator.
- Give each PR a verification swarm before it merges, and let Autopilot-stack or Autopilot-full carry the queue.
- Ask the coordinator for a plan backed by data, and have it answer open questions with prototypes before it asks you.

One prompt can carry a whole body of work, from research through execution:

```text
/pstack-cc:poteto-mode refactor this repo so its architecture is more agent friendly. use /pstack-cc:correct and /pstack-cc:architect on past commits and review comments to find the mistakes agents make most here. use /pstack-cc:recall for context from past chats. answer open questions with prototypes instead of asking me. come back with a plan backed by real data. once i approve it, run it with autopilot-stack or autopilot-full, and ask me which.
```

## Let loops start themselves

Every loop above still waits for you to start it. A scheduled or event-driven run removes that step. Software maintenance splits into stages that suit this well: triage a report, reproduce it, fix it, verify the fix. Two rules keep such a line trustworthy:

- Every stage can stop the line. Triage can decide the report is expected behavior, repro can fail to reproduce it, and the fixer can judge the change too risky. Each of those outcomes is useful, because it keeps bad work from reaching the next stage, where it costs more to undo.
- Every stage hands over evidence. Repro attaches screenshots and video of the broken state, and the fix attaches before-and-after proof. A human can then check that the agent fixed the right thing before reading a line of code.

pstack ships this as a dormant [automation pack](../../automations/benny/README.md) for Slack issue reports. One half triages each report. The other reproduces confirmed bugs and may prepare a small draft fix. Slack can't start Claude Code, so each half polls the channel, from a background session running `/loop` or from your own scheduler. The background form hasn't been tested live yet. To set it up, open Claude Code in the target repository and point it at [`FOR_AGENTS.md`](../../automations/benny/FOR_AGENTS.md). The second half is off by default. It runs your app and its own edits as the user who started it, and anyone who can post in the channel can set it off. Turn it on only in a container, in a virtual machine, or under a separate user account, move triage there with it, and protect your default branch on GitHub. The pack's [README](../../automations/benny/README.md#before-you-turn-on-reproduce) covers both.

**Pitfall:** a duration is not a finish condition. "work on this for 4 hours" gives the agent nothing to check, and you'll wake up to four hours of motion instead of a result. Give `/loop` a predicate that can pass or fail.

Next: [Steer with principle names](./08-principles.md).
