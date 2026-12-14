---
name: arena
description: "Spawn N parallel candidates at the same task, pick a base, graft the strongest parts of the losers into it. Use for /arena, 'arena this', 'throw it in the arena', or when one attempt at a non-trivial artifact would lock in the wrong shape."
disable-model-invocation: true
---

# Arena

Open a todo list with one entry per phase (Frame, Fan out, Cross-judge, Pick, Graft, Verify) before launching anything.

## Phase A: Frame

Every candidate gets the same prompt, so the prompt is the contract.

1. State the artifact each candidate is producing.
2. Derive the rubric, 3-6 concrete gradeable criteria for what success looks like on *this* task. It is the picker's tool in Phase D. Candidates only see the task.
3. Pick the runners from the `arena runners` line in `~/.claude/rules/pstack-models.md`, by default `opus high` and `sonnet high`. Each entry is one runner, spawned as `subagent_type: "pstack-cc:poteto-agent"`: pass `opus high` as `model: "opus"` and `effort: "high"` on its `Agent` call. An `inherit` entry is the parent model, so omit `model` and `effort` and spawn `general-purpose`. With no git repo, or a repo with no commit, `poteto-agent` cannot start, because it always gets a worktree. Spawn `general-purpose` with the same model and effort instead. If the `Agent` tool rejects an entry, use the same model at the nearest lower effort or drop the seat, keep at least two runners, and say so. Spawn more for multiple design directions, and repeat one model when the work is generation-bound, not judgment-sensitive. Every seat keeps its listed effort, per the Subagents section of the [**poteto-mode**](../poteto-mode/SKILL.md) skill.
4. Give each candidate its own output location (a git worktree where possible, otherwise `/tmp/arena-<slug>/candidate-<n>/`), per the [**separate-before-serializing-shared-state**](../principle-separate-before-serializing-shared-state/SKILL.md) principle skill.

   In a git repo with a commit, pass `isolation: "worktree"` on every runner's call. Claude Code makes that worktree when the subagent starts, by default from the remote's default branch and without your uncommitted changes. So every brief names the same commit to check out first, and a `general-purpose` seat is told to do it with `git switch --detach <commit>`. The commit is your `HEAD`, or the head of the change under study when that is not checked out (fetch it first if it is not local). When the task needs uncommitted changes, it is a snapshot instead. Run this at the repo root, with the paths you need in place of `.`. It prints the commit and leaves your branch, index, and files alone:

   ```bash
   (export GIT_INDEX_FILE="$(mktemp -d)/index"
   git read-tree HEAD && git add -A -- . && git rm -rqf --cached --ignore-unmatch .claude/worktrees && git commit-tree "$(git write-tree)" -p HEAD -m "Snapshot")
   ```

   Take a candidate back as its diff against that commit, so the snapshot never lands on your branch. Each brief also asks for the worktree path and any commit hashes back, and says to leave the model's name out of the files and commits.

## Phase B: Fan out

Every seat, the Phase C judge included, is a new subagent with a fresh context that gets only its brief. Never use `subagent_type: "fork"`, which copies your conversation and runs on your model. Never ask an earlier seat for a new judgment with `SendMessage`.

Spawn all N subagents in one message, each with the task, the path to the shared grounding, the commit to check out or its own output path, and instructions to produce the artifact and a short rationale naming the alternatives it considered and what it rejected.

If a candidate produces no output, proceed with N-1 and note the dropout.

## Phase C: Cross-judge

After all Phase B candidates complete, spawn one read-only judge from the `arena cross-judge pool` line in `~/.claude/rules/pstack-models.md`, by default `sonnet high`, `opus high`. Use `subagent_type: "Explore"`, say in the brief not to edit files, and compare `git status` before and after, in your checkout and in each candidate's worktree. The judge never runs on the author's model. You pick and graft, so the author's model is yours, and the judge is the first entry whose model is not the author's model. An `inherit` entry is the parent model, so it never judges. If you do not know your own model, use the first entry that names a model and say that the model check did not run. If the `Agent` tool rejects an entry, use the same model at the nearest lower effort, then the next such entry. If no entry is left, skip the judge and say so. The judge often shares its model with a runner, so its brief names candidates by path only and never says which model wrote which. While you read in Phase D, the judge scores each candidate, by path label, on each rubric criterion and recommends a base.

## Phase D: Pick a base

Read every candidate end to end before picking. Score each against the rubric criterion by criterion, not on holistic feel, and compare with the cross-judge when Phase C ran one. Agreement on the base confirms the pick. Disagreement means one of you is biased or the rubric was ambiguous. Read both rationales before deciding. When the judge alone prefers a candidate that its own model wrote, do not count that as confirmation.

Pick the base a future maintainer can extend most easily without breaking invariants. When two feel tied, prefer the cleaner boundary or smaller API, per the [**laziness-protocol**](../principle-laziness-protocol/SKILL.md) principle skill.

## Phase E: Graft

Walk each losing candidate once more for what is worth porting into the base, usually one or two things per candidate, not most of it. Fold each graft in by hand, per the [**redesign-from-first-principles**](../principle-redesign-from-first-principles/SKILL.md) principle skill, so the result stays coherent under one mental model. Don't paste mechanically.

If the candidates converge on one shape, that is strong agreement. Note it and ship the consensus shape. No graft is needed. If they wildly diverge, Phase A was under-specified. Reframe and re-run rather than averaging the divergence.

## Phase F: Verify

Verify the synthesized artifact like any other output, per the [**prove-it-works**](../principle-prove-it-works/SKILL.md) principle skill. If verification finds a problem the arena missed, either Phase A was wrong (re-frame and re-run) or a candidate caught it and you missed the graft (go back to Phase E). Don't paper over it.

## Outputs

One synthesized artifact, with a short synthesis note alongside naming the base and why, the cross-judge's verdict and which candidate shares its model, or that Phase C skipped the judge, each graft with its source candidate, what was rejected and why, any convergence or dropouts, and the verification result.
