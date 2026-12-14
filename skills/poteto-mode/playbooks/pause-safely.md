### Pause safely

**You own a clean stop. Leave a checkpoint a cold-start agent can resume from.** This is explicit only. On "keep going", "going to bed, keep going", or "don't stop", do not pause.

1. Stop at a safe boundary. Finish the current atomic step or back out of it. Start nothing new, and cancel any nested subagents, your `/loop`, and your watchers. Leave a running `pstack-run continue` alone, because the pause prompt interrupts it. Pause each background session you started that is working, blocked on a prompt, or needs a look with `pstack-run continue <branch> --stop --prompt-file <file>`, where the prompt file names this file by absolute path. Send them all at once as background commands, and wait for each report. If you set a done check, clear it with `pstack-run done-check clear --reason "<why>"`, because it would block the stop.
2. Take no irreversible action to pause. No PR and no push unless you already had one out.
3. Make the work durable. Commit uncommitted edits as one clear `wip:` commit on the current branch so nothing is lost. If the tree is broken, say so in the commit body in one line.
4. Write the resume note off-context. Capture intent, what you were doing, progress and what's verified, current state, next steps, key files, and gotchas. For the compaction trigger write it to a file like `/tmp/<slug>-resume.md`. If a show-me-your-work trail exists, point at it instead of duplicating it. For an unattended run, add the store, the `/loop` prompt, and the done check's command.

**Reply:** where you are in the loop, what's on disk versus still in your head (paths, no diff dumps), the commits you made and whether the tree is clean, and the first action on resume. This is a pause, not a final report.
