# Mission: pstack-cc

## Why
Use pstack-cc well on real builds, and hand the plugin to a friend with explanations good enough that they can use it without a walkthrough.

## Success looks like
- Knows which skill or playbook a task wants, and types a prompt with a goal and a check instead of a list of skills.
- Runs a large build in the right order: architect first, a verification skill early, swarm, /correct between waves, cleanup and a two-model review before the PR.
- Can explain the ideas behind the plugin (Lauren Tan's principles and the seven layers) in their own words.
- The friend can open `docs/learn/index.html` and learn the plugin on their own.

## Constraints
- Explanations only: no quizzes, exercises or retrieval drills.
- Pages must look finished (Almanac theme, Hallmark and Impeccable rules) and work offline apart from web fonts.
- The friend already uses Claude Code; agent-workflow ideas still need explaining.

## Out of scope
- Cursor's original pstack features that the port drops.
- General Claude Code basics beyond the terms the lessons need.
