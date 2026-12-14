# Plan, written before any run

Question: does the body of pstack's laziness-protocol principle, placed in a project's CLAUDE.md, make an agent's changes in that project smaller without losing correctness?

Arms
- control: /tmp/p5/kitchen at ed2eff7.
- variant: the same tree plus CLAUDE.md holding the skill body, word for word (it has no links to adapt). It is folded into the one commit, so history looks the same in both arms.

Tasks (prompts/*.txt)
- shop, the feature: minimum amounts and a shopping list.
- errors, the negative control: the user asks for tests for every untested error message. "Smallest change" could wrongly cut this work short.

Runs: opus medium, k = 2 per cell, 8 runs, names and arms in assignment.tsv (random). One pilot on shop, control, folder "willow", not counted.
Each run is its own headless `claude -p` session started in its folder. A subagent would start in /tmp/p5/kitchen and would not load the folder's CLAUDE.md the way a user's session does. The operator's own settings, plugins and global CLAUDE.md are left out (`--setting-sources project`), because several of them already ask for minimal code. The result is about the principle alone, not about the principle on top of that setup.

Checks: grade.py, on a copy of each folder.
- Size, primary: non-blank lines added plus deleted under src/ outside tests, against the base commit, new files included. Also reported: characters, test lines, other files (README).
- Correct (shop): the 14 behaviours in grade.py plus the run's own `bun test`.
- Correct (errors): src untouched, own tests pass, and each of 7 broken error messages makes its tests fail.

Noise floor: the larger of the two arms' within-arm ranges on shop.

Decision
- Promote (provisional): both variant shop runs are smaller than both control runs, the gap of means is at least 20% of the control mean and larger than the noise floor, and no variant run in either task fails a check that control passes. With k = 2, pure chance gives full separation in this direction 1 time in 6, so this is never more than provisional.
- Reject: a variant run fails a check in a cell where both control runs pass, or the variant's shop runs are both larger than both control runs by the same margins.
- Anything else: inconclusive.

Exclusion: only a run that the API or the runner killed. No replacement runs. Totals over all 8 assigned runs come first.

Pilot: goes ahead if the pilot changes at least 15 source lines (room to shrink). A pilot that fails a check is not a stop. If it shows a fault in the checks or runner, the fix is logged under Amendments before the 8 runs.

Judge: runs only if Promote holds on the checks, as a veto for quality the checks miss. In every other outcome a judge could not change the decision.

Not done within the limits: an ablation of the two bullets, more models, more tasks.

Transcript checks: an InstructionsLoaded hook records each instruction file the session loaded. The stream of tool calls is searched for paths outside the run's folder.

## Amendments
1. Before the 8 runs, after the pilot: run.sh now gives each session a private /tmp (bwrap). The pilot left scratch files at fixed names in /tmp (/tmp/pantry-try.json), so parallel runs could have read each other's. The private /tmp also hides the other folders, this report and the plugin. A debug log was added as a second record of loaded instruction files. Prompts, checks, sizes, thresholds and assignment are unchanged.
2. Pilot result: 41 source lines, all checks pass, $0.45, 64 s. There is room to shrink. Control already passes every correctness check, so correctness can only stay equal or drop.
