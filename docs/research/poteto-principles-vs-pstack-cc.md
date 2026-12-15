# Poteto's principles vs pstack-cc and how it is used now

Written 2026-12-15. Read only. Nothing else in the repo was changed.

Short answer. Lauren Tan ("poteto") has no technique called "7 steps". She has a list of **seven layers** (X post, 2026-12-07). Her rule is to put each check in the highest layer that can hold it, and to leave agent judgment for last. pstack upstream encodes most of this. pstack-cc kept the skills and principles unchanged and changed the models, effort and runtime. The current batch run follows her delegation, isolation and "no human blocking" habits. It does not follow her order of work. It fanned out nine workers over shared code before the shape, the contracts and the verification loop existed.

## 1. Sources

Primary means her own words or her own repo. A mirror means the same text read through a third-party page, because X needs a login.

| ID | Source | Date | Type | How I read it |
| --- | --- | --- | --- | --- |
| P1 | Her post on the seven layers. https://x.com/poteto/status/2130046873268334977 | 2026-12-07 21:08 UTC | Primary, via mirror | JSON of the same post at https://api.fxtwitter.com/poteto/status/2130046873268334977. I did not log in to X. |
| P2 | Post on the correction ladder. https://x.com/poteto/status/2089067865098113024 | 2026-08-16 | Primary, via mirror | same |
| P3 | Post on the inverse pyramid. https://x.com/poteto/status/2111133080526495985 | 2026-10-16 | Primary, via mirror | same |
| P4 | Post "slop is not happening to you". https://x.com/poteto/status/2109699980248408574 | 2026-10-12 | Primary, via mirror | same |
| P5 | Post on banning comments. https://x.com/poteto/status/2110149626133438732 | 2026-10-13 | Primary, via mirror | same |
| P6 | Post on layering and formal methods. https://x.com/poteto/status/2118416074601545968 | 2026-11-05 | Primary, via mirror | same |
| P7 | Post "quick fixes considered harmful". https://x.com/poteto/status/2121646643124809848 | 2026-11-14 | Primary, via mirror | same |
| P8 | Post "start with 0 skills". https://x.com/poteto/status/2093182292915298366 | 2026-08-28 | Primary, via mirror | same |
| P9 | Post "the best memory is the one you didn't need". https://x.com/poteto/status/2094287476840124811 | 2026-08-31 | Primary, via mirror | same |
| P10 | Post on restating the goal. https://x.com/poteto/status/2104744961904394699 | 2026-09-29 | Primary, via mirror | same |
| P11 | Two replies on deterministic guardrails. https://x.com/poteto/status/2129498256610832769 and https://x.com/poteto/status/2130101150418346219 | 2026-12-06, 2026-12-08 | Primary, via mirror | same |
| R1 | pstack README, guide chapters 01 to 10, poteto-mode SKILL.md, playbooks, skills. Repo https://github.com/cursor/plugins/tree/main/pstack | commit 67f6abc (local copy) | Primary | /tmp/pstack-upstream/pstack and /tmp/pstack-upstream/harness/pstack/claude-code |
| L1 | pstack-cc: SPEC.md, UPSTREAM.md, skills/poteto-mode/, skills/setup-pstack/, skills/swarm/ | 2026-12-14 | Local | /home/tuff/Projects/pstack-cc |
| L2 | Usage digest | 2026-12-14 22:17 to 2026-12-15 10:15 | Local | /tmp/dcmreview/digest.json and ~/.claude/rules/pstack-models.md |

Secondary pages I used only to find the primaries, never for a quote.

- https://ai-on-x.takushio2525.com/en/articles/20261209-poteto-seven-deterministic-agent-layers/ (2026-12-09). Summary of P1. It gives the status id and the talk link.
- https://wayne.is-a.dev/blog/poteto-seven-layers/ (2026-12-08). A long study that links many of her posts. It cites an older pstack commit (aa9d1df), not 67f6abc.
- https://poteto.fyi/en/articles/ and https://www.teapawt.net/poteto/articles. Summaries and a title list of her X articles (Loops You Can Trust 2026-06-24, Complete Guide to pstack Pt. 1 2026-08-31, Pt. 2 2026-09-09). I found no personal blog of hers.

Not verified, and why.

- Her AI Engineer talk "All Code Is Slop (Except Mine)" (https://www.youtube.com/watch?v=O_zcc6Xl12g). YouTube returned PLATFORM_BLOCKED for the page and RATE_LIMITED for subtitles. I stopped using that channel. P1 says the list was "extracted from my AIE talk", so the talk is the origin, but I did not read it.
- Her X articles (Guide Pt. 1, Pt. 2, Loops You Can Trust). I only saw third-party summaries, so I do not quote them.
- The twitter channel returned NEED_LOGIN and was not used. The web channel returned RATE_LIMITED near the end of the research (retry after about 3500 s) and was not used again.

## 2. Is there a "7 step" technique?

Not under that name. What exists:

1. **The seven layers** (P1, 2026-12-07). Ordered top to bottom. It is a stack of checks, not a sequence of steps. This is almost certainly what the "7" refers to.
2. A four-item **correction ladder** (P2, 2026-08-16).
3. A four-item **inverse pyramid** (P3, 2026-10-16) that the seven layers grew out of.
4. The pstack guide's chapter order (setup, poteto-mode, understand, design, build and clean, verify and ship, overnight). This is a reading order, not her technique.

## 3. Her principles, quoted

### 3.1 The seven layers (P1)

Framing, from her post:

> "most of these techniques push agent judgment into determinism, leading to more predictable results, and much more token efficiency as your codebase governs itself. and it doesn't lock you into any vendor's proprietary products, since it's code you own yourself."

> "there is a tiny sliver of things that require agent judgment in the form of rules or skills. these need to be eval-ed so you can rigorously confirm if they actually improve outcomes or not."

The seven, with her headings:

1. "Codebase shape (the right thing is the easy thing)": types, "making illegal states unrepresentable", deep modules, codemods, "Deleting dead code and legacy APIs so agents can't copy the wrong pattern".
2. "Static analysis (catches problems before anything runs)": type checking, custom lint rules, formatters, architecture and import-boundary checks, dead code detection.
3. "Testing (checks behavior on examples)": "Integration, and end-to-end tests (less unit tests)", snapshot and golden tests, property-based tests, differential and contract tests, mutation testing.
4. "Formal methods (proves behavior on all inputs)": TLA+, Lean or Coq, SMT solvers, design by contract.
5. "Runtime (checks what actually happens in production)": assertions, deterministic simulation, record and replay, observability, flags, canaries.
6. "The feedback loop (what makes all of the above usable by agents)": "CI gates, hermetic and reproducible builds, sandboxed environments", "Fast test loops, evals".
7. "Agent judgment": "Rules, skills, prompts, and code review, only for things no tool above can decide".

### 3.2 Earlier ordered lists

P2 (2026-08-16): "every time you intervene and correct your agent, you should think about how to eliminate it entirely. in order of value: 1. categorically eliminate the problem through better architecture or choice of data structures 2. turn it into a lint rule or test so CI catches it 3. turn it into a skill or rule 4. have humans review the code to catch it (ngmi)"

P3 (2026-10-16): four layers, "codebase improvements", "static analysis", "prose", "human review". Then: "this forms an inverse pyramid: you want most of your effort at the top, least at the bottom."

### 3.3 Other principles in her own words

- Verify and treat the codebase as memory (P4, 2026-10-12). "the 2 things you should know to cut through all the noise: 1. you need to give your agent a way to verify its own work ... 2. your codebase is memory". "forget rules and skills. you can add those later." "every nit and every annoyance you've ever seen ... needs to turn into a constraint, or the agents will just keep repeating those same mistakes like a virus in your code."
- Go deep before wide (R1, README). "if you want to go fast, go deep first." "when you can go deep on one agent and trust it to write good, verifiable code, you can truly parallelize with confidence."
- Prefer structure over text (P9, 2026-08-31). "the best memory is the one you didn't need because the codebase already reflects it."
- Root causes over bandaids (P7, 2026-11-14). "quick fixes considered harmful ... sometimes you want it to fix the root cause instead even if it's more invasive".
- Comments are a vector (P5, 2026-10-13). "ban and delete most if not all code comments! agents love copying what already exists."
- Start with nothing and measure (P8, 2026-08-28). "i would actually start with 0 skills and observe whether agents are doing a good job or not ... you want to be scientific about it too, comparing whether or not the skill actually makes the agent smarter."
- Layering, with humility about formal methods (P6, 2026-11-05). "you'll still need to layer your codebase: constraints and guardrails (types, lint rules, api design, refactoring), empirical verification (tests, evals, real usage), and formal verification for the parts that really need it."
- Restate before acting (P10, 2026-09-29). "restate in your own words what you think my goals are and what the problem i'm trying to solve is".
- Deterministic guardrails save tokens (P11, 2026-12-06). "making constraints and guardrails deterministic is a great way to save tokens - far cheaper than a bunch of rules and skills".

### 3.4 What the guide adds (R1)

- Feature playbook: "You own the design. Plan, review, verify. Delegate implementation." "Code-coupled work (one feature, one migration) goes to a single owner ... Parent-level fan-out is for slices that produce independent artifacts." (skills/poteto-mode/playbooks/feature.md)
- figure-it-out, Phase B: "Build the verification harness before the work", "Scaffold and verification come before features", "Parallelize only across seams". (skills/figure-it-out/SKILL.md)
- Guide 04: "Boundary-crossing work triggers /architect on its own."
- Guide 02 and 10, pitfalls: "Enumerating skills in the prompt ... reorders steps the playbook already sequences." "Parallel agents in one worktree." "Looping before you trust the loop."
- Guide 06: "Verification is the slowest step in most agent work ... Make the agent able to do it, and you stop being the bottleneck."

## 4. Comparison

Verdict key: FOLLOWS, PARTLY, NOT YET, UNKNOWN (the digest cannot show it).

### 4.1 The seven layers

| Layer | Where upstream pstack encodes it | pstack-cc | Your current use, with evidence | Verdict |
| --- | --- | --- | --- | --- |
| 1 Codebase shape | architect, Foundational Thinking, Model the Domain, Type System Discipline, Subtract Before You Add, Migrate Callers Then Delete Legacy APIs, Laziness Protocol. poteto-mode: "Code → name the data shape first. Across a function boundary → architect." Feature playbook step 2 "architect for the shape". | Kept. No diff hunk touches the Principles section of poteto-mode against upstream's Claude Code tree, so its text is identical. | architect was not run before the swarm. Your own later answer (L2, helpArch 2026-12-15 06:59): "the token checker was written three times and the OpenBao reference resolver twice; two crates chose different crypto backends ... two Kafka brokers were built". It also says contracts sat "only in prose, with no shared type or crate. Each worker built its own copy." The 09:40 status still lists the third token checker and two resolvers as known defects for a later pass. | NOT YET |
| 2 Static analysis | correct ("a lint whose error names the fix"), typescript-best-practices, no-comments. Upstream has no static-analysis skill; your own poteto-help answer said so (L2, helpStatic). | Kept. | A CI gate exists, but it "builds only Rust crates, so each slice pinned its other images in its own way" (L2, helpArch). Clippy pedantic and Pyright errors are listed as work for after the PR (L2, helpStatic). | PARTLY |
| 3 Testing | tdd, Test Behavior Not Implementation, Bug fix playbook (failing test first), Prove It Works. | Kept. | Strong on integration-style checks. The batch has a 72-case UAT run, and a separate agent wrote a blind held-out phrase set for detection (L2, agents 23:48, "Write blind held-out phrases"). No property, golden or mutation tests appear. | FOLLOWS (integration), NOT SEEN (rest) |
| 4 Formal methods | create-formal-verification-skill, maintain-formal-verification-skill, statechart. She hedges them in P6. | Kept. Role line "formal verification: opus high". | At setup you chose "leave both for later" for the verification skill and the formal skill (L2, sessionA 22:20). setup-pstack recommended waiting because there was no code yet. That matches her hedge in P6. | FOLLOWS her hedge. Revisit once there is a state machine worth checking. |
| 5 Runtime | show-me-your-work, Make Operations Idempotent, runtime-forensics, benchmark-checklist, Explain the Number. | Kept. | A "netpol-check" and a decision log are planned (L2, leftAns). Detection accuracy is reported as macro F1 with a held-out set. No sign of benchmark-checklist or runtime assertions. | UNKNOWN |
| 6 Feedback loop | create-verification-skill, maintain-verification-skill, Autonomous run (done check), Eval playbook, worktrees and cloud isolation. figure-it-out Phase B: harness before the work. Guide 01: "If you're new to pstack, say yes." | Kept. Isolation is now worktrees plus background sessions. | The verify skill was created at 04:19, about six hours in, after nine slices were built (L2, user prompt "create-verification-skill" 04:19). At 09:40 your status says: "This is the first time every slice runs together on one cluster. Until now each worker ran its own cases on its own cluster." Integration fixes ran from 03:42 to 10:08 (five poteto-agent rounds). | NOT YET (late) |
| 7 Agent judgment | no-prose, reflect, automate-me, Eval playbook, Encode Lessons in Structure. The Eval playbook is the one she links in P8. | Kept. pstack-cc adds a models rule and a done-check hook. SPEC build step 7 says to run the Eval playbook once on a small real project. | The run uses a 13-line models rule (everything high) and the full plugin. No eval of either appears. Whether SPEC step 7 was ever run is not in the digest. | NOT SEEN |

### 4.2 Her other principles and practices

| She says | Upstream encoding | pstack-cc | Your current use, with evidence | Verdict |
| --- | --- | --- | --- | --- |
| Go deep on one agent, then parallelize (R1 README) | Feature playbook: code-coupled work to a single owner. figure-it-out: parallelize across seams only. Separate Before Serializing Shared State. | Kept. | You said "if possible its best to /pstack-cc:swarm the batch rather than building it alone" at 22:24. Six Sonnet-high workers started at 22:29, eight minutes after the run began and before any contract existed. Three more started at 02:01. The slices shared token checking, crypto backends, namespaces and images (L2, helpArch). | NOT YET |
| Eliminate every correction at the highest layer (P2, P4, P9) | correct, Encode Lessons in Structure. A class counts at two repeats. | Kept. | You asked at 04:26 whether to use correct. The answer named four classes that had already repeated and said to run it after the PR is open. So repeats continued through the second wave and all fix rounds. | PARTLY (right tool, late) |
| Verify first (P4, guide 01 and 06) | create-verification-skill offered at setup. Prove It Works. | Kept. | Offered once and deferred (22:20). Created at 04:19. Workers reported PASS, ISSUES or BLOCKED with evidence. Some logged unobserved outputs as deviations instead of failures, and a harness check now blocks that (L2, helpCorrect). | PARTLY |
| Agents write, you own the design. Fresh agents per task (Feature playbook, poteto-mode "Fresh subagents by default") | poteto-agent per delegate, fresh for each fix, own worktree. | Kept. Worktree isolation added. | All 19 Agent calls used isolation worktree. Each fix round was a new named agent on Opus high, not a resumed one. The detection fix and the blind held-out set were done by different agents. | FOLLOWS |
| The agent that judges is not the one that wrote it (Shipping, show-me-your-work "final review") | final review role, different model than the author. | Kept in spirit. Claude models only. | The 09:40 plan lists "a final review by a different model" and "audit the decision log". Not yet done at the end of the digest. | PLANNED |
| Do not block on the human (Never Block on the Human) | Autonomy section. | Narrowed. pstack-cc pauses before messages to outside people. | Your prompt said to record human steps as "pending and carry on". The status table shows PENDING_HUMAN cases. No AskUserQuestion appears in the batch session. PR is to be opened ready, not merged. | FOLLOWS |
| Clean before commit: deslop, then no-comments (poteto-mode, guide 05). Comments are a virus (P5) | deslop, no-comments, comment-sicko. | Kept. | Both are in the 09:40 "before the PR" list. | PLANNED |
| Start with nothing, test what helps (P8) | Eval playbook, no-prose. | Kept. | See layer 7. | NOT SEEN |
| Restate the goal first (P10) | poteto-mode: "First message → restate the user's goal and the smallest change". in-your-own-words. | Kept. | The digest has only the user's prompts, not the first reply. | UNKNOWN |
| Name a done check and the proof you want (guide 02) | Autonomous run done check. | Kept. | Your prompt named sources of truth and said to settle pass marks yourself. It did not state a pass or fail finish. The 72-case UAT run probably acts as one, but that is in the spec, which I did not read. A worker proposed the detection pass mark, then missed it on held-out data ("Held-out accuracy FAILED the proposed pass mark", L2). | PARTLY |
| Do not list skills in the prompt (guide 02, 10) | Pitfall in the guide. | n/a | You named /pstack-cc:swarm directly. That is a deliberate override. It also skipped the poteto-mode route for large work: "Large, cross-cutting, or unattended work ... routes to figure-it-out". The digest does not show figure-it-out running. | PARTLY |
| Guard the context window (principle) | Guard the Context Window. | Kept. | Four compactions in 12 hours: three typed (22:23, 22:35, 07:00) and one automatic (01:26). Two came in the first 15 minutes, while the main thread was still reading the spec. Slice work did go to subagents. | PARTLY |

### 4.3 pstack-cc changes that affect how she works

| Topic | Upstream (her defaults) | pstack-cc (L1) | Your rule (L2) | Note |
| --- | --- | --- | --- | --- |
| Code delegates | Opus 5.5 xhigh. Guide 01: "No role runs above xhigh". | opus medium. No role above high. | opus high | pstack-cc lowered the ceiling. Your high is one step under her default level. |
| swarm workers | Upstream default is Opus 5.5 high (swarm SKILL.md). Guide 01: swarm workers run at high. | sonnet medium ("bounded tasks with a check at the end", SPEC) | sonnet high | The model family differs from upstream. Your slices were not small bounded tasks. They were whole build slices with their own clusters. The Feature playbook says code-writing goes to the feature model, which in your rule is opus high. |
| Panels, final review | Fable, Opus and Gemini, one runner each. | Claude-only panels in fresh contexts. | arena runners: opus high, sonnet high. | Matches SPEC. No panel ran in the digest. |
| Effort policy | "Raise any other role one step ... lower it one step for judgment, and two or more steps for routine work." | Same idea. Adds "Higher effort is not better by default." | Header says "Use high only for review, security and design." Every line is high. | Your file contradicts its own first line. The budget setting (large) set everything to high on purpose. |
| Autonomy and pauses | Team chat and ticket updates proceed. | They pause. | n/a | Not relevant to the batch. |
| Principles, playbooks, skills | 24 principles, 22 playbooks, 36 skills. | Same set, same text. Only names, models, runtime and worker.md rules changed (UPSTREAM.md). | n/a | No loss of her principles in the port. |

## 5. What happened in the run (L2)

- 22:17 to 22:20. setup-pstack wrote the large-budget rule. Both verification offers were deferred.
- 22:20. /pstack-cc:poteto-mode "Build specs/batch-1.md ... settle it as you normally would and record how." Two interrupts and a compaction by 22:23.
- 22:24. You asked for swarm. 22:29. Six workers, Sonnet high, each in a worktree (governance, supply, zones, identity, detection, control).
- 23:31 to 23:56. Reports came back as ISSUES. Detection: seven of nine cases BLOCKED and held-out accuracy under the proposed pass mark.
- 23:33 onward. Opus-high poteto-agent fix rounds (identity, detection, network policy). A separate agent wrote the blind held-out phrases.
- 01:26. Automatic compaction. 02:01. Three more Sonnet-high workers (catalogue, dataplane, installer).
- 03:42 to 07:03. Integration fixes, the verify skill (04:19), three poteto-help questions (static analysis 04:23, correct 04:26, architect 06:59), another compaction (07:00).
- 07:04 to 07:08. Local cleanup. 131 GB freed. A new script and a post-merge hook were added.
- 09:40. "The building is mostly done." One fix worker running, full 72-case UAT run still ahead.
- 10:08. Another fix agent (per-zone catalogue executor).
- Totals. 19 Agent calls. Nine general-purpose Sonnet-high workers. Nine pstack-cc poteto-agent Opus-high fixers. One general-purpose Opus-high writer. Twelve slices in the batch, so three were built by something not visible in the digest.

## 6. The gaps that matter most

Ranked by how much they cost this run.

1. **Fan-out before shape.** Her order is shape, then verification, then parallel work. Your run was parallel first. The cost is visible in your own words: duplicated verifiers, mixed crypto backends, namespace mismatches, two brokers. Each one forced a fix round. Sources: R1 README "go deep first", Feature playbook, figure-it-out Phase B, P4.
2. **Verification came late.** The first all-slices run on one cluster happened about 11 hours in. Her layer 6 is "what makes all of the above usable by agents". An early shared environment would have exposed the contract clashes in hour two.
3. **Corrections were not turned into structure while the run was live.** Her P2 ladder says do it at each correction. You asked at 04:26 and were told to wait for the PR. The repeats had already happened twice, which is pstack's own threshold.
4. **The worker model does not match the job.** pstack-cc chose Sonnet for bounded tasks. These were whole feature slices. Upstream sends feature code to the feature model. I cannot show that Sonnet caused any defect, because I cannot separate it from the missing contracts. Label: inferred, not measured.
5. **Your own configuration is unmeasured.** She says to eval rules and skills. The models rule, the Sonnet choice and the all-high effort have no eval behind them.
6. **No stated pass or fail finish in the prompt.** Workers set their own pass marks, then missed them. The separate blind set was the right repair.

Things that are going well, so you keep them: fresh agent per fix, a worktree per agent, separate author and judge for the held-out set, human steps recorded as pending, no merge by the agent, a decision log, and deslop plus no-comments planned before the PR.

## 7. Concrete changes in how to work

1. **Add a wave 0 to any multi-slice batch.** One owner builds the skeleton, shared crates or types, the namespace and image-pin contracts, and the CI gate. Put the contracts in code, not in plan.md. Then fan out. Use /pstack-cc:architect on the shared boundaries first, or let poteto-mode route to figure-it-out and follow its Phase B. Rule of thumb from the Feature playbook: slices that touch the same code go to one owner.
2. **Stand up the integration environment before wave 1.** Run /pstack-cc:create-verification-skill when the first runnable slice exists, not after the build. Make the gate cover every language and image, not only Rust crates. Run all slices together on every merge, even if slowly.
3. **Run /pstack-cc:correct between waves.** After wave 1 reports, run it. Block each class named in your own answers: one token verifier, one crypto backend feature set, image digests, no shared CARGO_TARGET_DIR. Write the lint or check, prove it fails on the real past commit, then start wave 2. Keep the rule table it produces.
4. **Choose the worker model on purpose.** For build slices that write real code, set the swarm workers line to Opus, or spawn poteto-agent per slice. Keep Sonnet for read-only or mechanical swarms. Then test the choice with the Eval playbook on one repeated slice, as she asks in P8.
5. **Make the models rule say one thing.** Either keep high everywhere and delete the header line, or use a medium budget and raise only architect, judgment and review roles to high. The header you have says the second.
6. **Put the finish in the prompt.** For example: "done means every UAT case is PASS, PENDING_HUMAN or BLOCKED with the command output saved; pass marks come from the spec or a separate agent, not the builder." Her guide asks for a check that can pass or fail.
7. **Frame before the first compaction.** Write the plan and contracts to a file in the first few minutes so a compaction cannot lose them. Keep the main thread to reading and routing.
8. **Know what you are overriding.** Naming /pstack-cc:swarm is fine as a choice. Say so, and still run the framing step that poteto-mode would have done.
9. **Later, not now.** Formal methods and property tests earn their place once a state machine or parser exists (P6). Record that as a decision, as you did at setup.

## 8. Unverified and limits

- I did not read the AIE talk, her X articles, or anything behind a login.
- Her quotes are from the mirror JSON of her posts. I did not compare against x.com itself.
- The digest has user prompts, skill and agent calls, and some results. It does not have the worker briefs. I cannot say whether each brief started with "Read <path>/worker.md" as poteto-mode requires. I cannot say whether figure-it-out, show-me-your-work, or the todo list were used. TodoWrite and Task tool calls do not appear in the tool counts.
- Which skills the main thread read with the Read tool (96 reads) is not visible, so UNKNOWN rows may be better or worse than shown.
- I did not read specs/batch-1.md, docs/fixed-decisions.md or the project repo. Claims about the 72 UAT cases come from your own status message.
- Three of the twelve slices were not built by a visible Agent call.
- The effect of Sonnet versus Opus on defects is inferred, not measured.
- The session was still running at 10:15. Later events are not covered.
