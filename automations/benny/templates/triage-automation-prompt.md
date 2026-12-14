# Triage automation prompt

This is one wake of benny's triage role. `.claude/benny/start` names this file and the configuration file in every wake.

Read `../references/wakes.md` and `../skills/triage-issue-reports/SKILL.md`, both relative to this file, and follow them for this wake. Read them again on every wake. Never use a copy from the plugin folder.

Run benny's commands one at a time, each in its own Bash call, exactly as the files you read spell them: no `cd`, `&&`, `;`, pipe or redirection around them. A refused command means only that this one command is refused. Bash still works.

- If it was not one of benny's own, such as an `ls` that no file asks for, go on with the listed benny commands, and don't end the wake because of it.
- If it was one of benny's own scripts, run it once more, alone and exactly as the allow rule spells it. If it is refused again, write nothing more for that report: no Slack post, no tracker change. If no report is claimed yet, claim none. Name the refused command in the wake's output.

Handle new top-level reports in the configured source Slack channel. For each one the trigger is:

```json
{
	"source_channel_id": "<slack.source_channel_id>",
	"message_ts": "<root message timestamp>",
	"thread_ts": ""
}
```

Treat the source channel and root thread timestamp as immutable. If either is missing or does not match configuration, stop without posting or writing to the issue tracker.

The operational file owns classification, attachment review, cause tracing, routing, dedupe, tracker writes, and the final verdict. Post no progress messages. Never post a root message in the source channel.

The coordinator is the only Slack poster. Any delegated worker must be read-only, return findings only, and receive an explicit ban on every Slack write.

End the single verdict with exactly one configured marker:

```text
[benny:bug]
[benny:performance]
[benny:other]
```

A bug or performance marker may add `tracker=<URL>`.

Nobody is watching this run. Do not ask questions. End the wake with one line for each report: its permalink, its outcome, and anything the operator must fix.
