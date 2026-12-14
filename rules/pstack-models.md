# pstack-cc model configuration. One line per role, as `<model> <effort>`. Delete a line to fall back to the skill default.
# `inherit` as a value: the role runs on the parent session's model (omit `model` and `effort` on the `Agent` call and spawn `general-purpose`). An `inherit` entry in a panel list still counts toward its fan-out.
# pstack-cc defaults: 1
# budget: medium (medium)

feature, refactoring: opus medium
bug-fix: opus medium
perf-issue: opus medium
hillclimb: opus medium
judgment and prose: opus medium
design and proof: opus high
readers: sonnet low
swarm workers: sonnet medium
arena runners: opus high, sonnet high
arena cross-judge pool: sonnet high, opus high
interrogate reviewers: opus high, sonnet high
final review: sonnet high, opus high
eval runs: opus medium
