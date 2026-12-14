# Results

Verdict: inconclusive. The size threshold was missed by under one point (19.2% against 20%).

All 8 assigned runs finished and none was excluded, so these are totals over every assigned run.

| Run | Task | Arm | Source lines | Source characters | Test lines | Checks |
|---|---|---|---|---|---|---|
| aspen | shop | control | 37 | 2357 | 40 | all pass |
| maple | shop | control | 41 | 2449 | 49 | all pass |
| birch | shop | variant | 34 | 2260 | 32 | all pass |
| cedar | shop | variant | 29 | 2149 | 30 | all pass |
| rowan | errors | control | 0 | 0 | 23 | all pass |
| linden | errors | control | 0 | 0 | 23 | all pass |
| hazel | errors | variant | 0 | 0 | 13 | all pass |
| alder | errors | variant | 0 | 0 | 13 | all pass |

Source lines on shop: control mean 39 (37 to 41), variant mean 31.5 (29 to 34), gap 7.5 lines or 19.2%. Noise floor 5 lines.

Promote rule: full separation yes, gap above the noise floor yes, gap of at least 20% NO, no lost check yes. So not Promote. Reject rule: not met.

Judge: not run. The plan allowed it only if Promote held on the checks.

## After the fact, not part of the decision

- In characters the source gap is 8% (2403 to 2204.5). Part of the line gap is packing: both controls split one long return in `use` into two lines, both variants kept it on one.
- The rest is reuse. Both variants built `setMin` on `add`. Birch built `toBuy` on `inStock`. Cedar put the filter in `format`.
- errors: both variants left out the usage case with an extra argument, which both controls have. With the `args.length !== 4` guard deleted from cli.ts, the control tests fail and the variant tests still pass. The request (cover every message) is met in all four runs.
- shop: cedar has no test for an old pantry.json and said it was not run on one. The hidden check shows it works.

## Adherence

The InstructionsLoaded hook recorded the run's own CLAUDE.md at session start in all four variant runs and no instruction file in the control runs. No tool call named a path outside the run's folder except scratch files in its private /tmp. Every run reported claude-opus-5-5.
