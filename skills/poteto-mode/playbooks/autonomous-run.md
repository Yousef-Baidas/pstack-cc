### Autonomous run

**You own the exit condition. Define done, then drive to it without stopping.**

1. State the exit condition as a checkable predicate before the first iteration (tests green, repro fixed, all N PRs merged, pixel-diff zero).
   When the work should outlive the terminal, the root of the run is a background session. The operator types `/bg` in this chat, or you start one with `claude --bg --name <name> "<kickoff>"`, whose kickoff names `SKILL.md` and this file by absolute path and passes on every gate and grant the operator gave.
   The root then sets the predicate as its own done check, as a command that passes only when the predicate is true: `pstack-run done-check set -- <command>`. The root cannot end the run until that command passes. It can still end a turn while a `/loop` wakeup, a subagent, or a monitor is pending.
2. Pick the wake mechanism using Claude Code's `/loop` command (a built-in, not a pstack-cc skill). An event to watch (CI, a merge, a ref advancing) gets a watcher subagent that wakes you on the event, with a long time-based heartbeat as fallback. No event gets a fixed-interval heartbeat sized to when the result is worth re-checking. The loop's prompt names the file to read by absolute path, because a fired prompt cannot run a `/pstack-cc:` command. Pick each subagent's reasoning level for the job, per the Subagents section.
   A shutdown or reboot stops the root until the operator replies to it in `claude agents`. Whenever the root comes back, it lists its scheduled tasks, starts the loop again if it is gone, and starts its watchers again.
3. Each iteration makes the smallest change the evidence justifies, verifies it against the predicate, commits if it advanced, discards changes that didn't help. Belt-and-suspenders that "might help" gets reverted, not left to ride.
   Sequence the work via the **sequence-verifiable-units** principle skill, verifying each unit before the next instead of batching checks at the end.
4. Mid-run discoveries that support the goal are yours. Address broken skills, related bugs, flaky verifiers, review noise, tooling failures, orphaned follow-ups, and fixable drift yourself via poteto-mode. Put out-of-band fixes in their own PR. Do not park reversible work for the human or use `AskUserQuestion`. Surface only irreversible actions, genuine product or preference calls no experiment can settle, or a real dead end. Keep the predicate as the main drive, and return to it after each side fix.
5. Checkpoint every iteration via the **show-me-your-work** skill, a row for what changed and whether the predicate moved.
6. Stop when the predicate is met. Cancel the loop and the watchers first, so the done check runs as you stop. It turns itself off when it passes. A plateau is not a stop, so keep going and pivot your approach to push past it. Surface a genuine dead end rather than spinning: cancel the loop and clear the done check with `pstack-run done-check clear --reason "<why>"`. Do the same when the operator says stop. Never relax the predicate, or clear the check, to declare victory.

**Reply:** the exit condition, iterations run, what landed, what was discarded, final predicate state.
