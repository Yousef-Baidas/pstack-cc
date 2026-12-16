---
name: poteto-help
description: Guides users through pstack setup, /pstack-cc:poteto-mode, and picking the skill, playbook, or principle for a task. Type /pstack-cc:poteto-help with a question.
disable-model-invocation: true
---

# Poteto help

Answer the user's question about pstack, hand them a prompt they can send, and quote the file the answer came from. For a help question, don't start the work. The user asked how, and a pstack run spends real tokens, so let them send the prompt.

A message that asks for work, such as "use pstack to fix this bug", is not a help question. Read [`poteto-mode`](../poteto-mode/SKILL.md), do the work under it, and mention once that `claude --agent pstack-cc:poteto-agent` starts a session with it on.

This file maps questions to the skills and guide pages that hold the answers. Those files own the details. Read the file you route to before you quote it, and trust it when it disagrees with this map. The links here point into the installed plugin, which the user may not be able to open, and the files have no public copy. Quote the lines that answer the question, and name the file by its path in the plugin.

## Find out what they need

Infer the need from the message and the conversation. A named situation, such as "which skill reviews a PR?", goes straight to its section. If the need is still unclear, ask one multiple-choice question with these options, then answer only the section they pick:

- Get set up
- Start a task with `/pstack-cc:poteto-mode`
- Pick a skill for a situation
- Fix a run that went wrong
- Make pstack my own

Check the state that changes the answer, and mention it only when it does:

- No `.claude/rules/pstack-models.md` in the project means `/pstack-cc:setup-pstack` hasn't run in this project, so every role uses its default model. Each project has its own rule.
- No `verify-*` skill or other app harness in the project means agents have no scripted way to drive the app. Mention `/pstack-cc:create-verification-skill` when the question is about proving a change works.
- No formal verification skill in the project means no property is checked past what tests reach. Mention `/pstack-cc:create-formal-verification-skill` when the question is about a race, an invariant, or another case tests rarely hit. When one exists and the code it covers changed after the commit it records as last in sync, mention `/pstack-cc:maintain-formal-verification-skill` if the question touches that code.

When the model rule is missing and it matters, ask whether the user wants to pick a model for each role and a reasoning budget now. It matters when the user is new, the question is about setup or cost, or the answer depends on which models run. Ask at most once per chat. If the need is also unclear, ask both questions together. Offer two choices:

- Now: give them `/pstack-cc:setup-pstack` to type, and answer their question too.
- Later: answer their question, and add one line saying every role keeps its default model until they run `/pstack-cc:setup-pstack`.

## Get set up

1. Install with `/plugin marketplace add Yousef-Baidas/pstack-cc`, then `/plugin install pstack-cc@pstack-cc`. The [README](../../README.md#install) covers access to the private repository, a local folder, and updates. When you can read this file, the plugin is already installed, so skip to step 2.
2. Run [`/pstack-cc:setup-pstack`](../setup-pstack/SKILL.md). It asks for a reasoning budget, `medium` by default, maps a model to each role, and writes a rule. The rule applies to new sessions. Then it offers once each to generate a verification skill and a formal verification skill for the project, unless the project already has one.
3. Start a real task with `/pstack-cc:poteto-mode`, a goal, and a check that can pass or fail.

Installing changes nothing until the user invokes a skill or turns on the `router` option below. Only `/pstack-cc:setup-pstack` loads from the user's words. The [README](../../README.md) and [guide page 1](../../docs/guide/01-setup.md) have the details. Offer to word their first prompt with them, per [`references/prompting.md`](references/prompting.md).

If cost is the worry, say where the tokens go and how to spend fewer. pstack spends extra tokens on subagents and review panels. Rerun `/pstack-cc:setup-pstack` and pick a smaller budget or cheaper models. A role set to `inherit` runs on the chat's model and effort, which saves tokens when the chat runs on a cheaper model. A shorter panel list runs fewer subagents, one for each entry. Save `/pstack-cc:poteto-mode` for work that needs rigor.

Claude Code prefixes plugin commands, so each command the user types starts with `/pstack-cc:`, such as `/pstack-cc:poteto-mode`. A command runs directly at the start of a message. Later in a message, it must be a separate word with no punctuation attached.

Other tools can read the skills, because they use the Agent Skills format. But most workflow skills, including `/pstack-cc:poteto-mode`, `/pstack-cc:how`, and `/pstack-cc:teach`, spawn Claude Code subagents, some with per-role models, and `/loop` and `claude --agent` are Claude Code features, so those parts may not work there.

## Start a task with `poteto-mode`

`/pstack-cc:poteto-mode` matches the task to a playbook, copies the playbook's steps into the todo list, and runs the other skills as the steps need them. A good prompt states the goal and how to tell it's done. It doesn't list skills, because a hand-written sequence tends to drop or reorder steps the playbook would keep. Read [`references/prompting.md`](references/prompting.md) before you help word one. [Guide page 2](../../docs/guide/02-poteto-mode.md) has examples.

Whether `/pstack-cc:poteto-mode` stays on depends on how the user starts it:

- Typing `/pstack-cc:poteto-mode` puts the skill in the chat, and it stays there for later turns. A long chat can still stop following it, so type it again for each new task.
- `claude --agent pstack-cc:poteto-agent`, run in a shell, starts a session that works this way from the first message. It runs on the agent's own model, Opus.
- The plugin's `router` option does the same for every new session, on the session's own model. Every new session then spends tokens reading the skill, so it's off by default. To turn it on, the user types `/plugin configure pstack-cc@pstack-cc`, turns on "Keep poteto-mode on", and starts a new session. The same command turns it off.

Mid-chat, "new task" makes the mode match a fresh playbook. `/pstack-cc:poteto-mode` already uses `poteto-agent` for the subagents its playbook steps spawn. To get the same style from a subagent of your own, spawn it with `subagent_type: "pstack-cc:poteto-agent"`.

## Pick a skill

The default answer is `/pstack-cc:poteto-mode`, which runs most of the others when its steps need them. Name a skill directly when the user wants more or less of something than the playbook gives. Read the skill before you recommend it, and give one example prompt.

| The user wants to | Skill |
|---|---|
| Do any non-trivial task with rigor | [`/pstack-cc:poteto-mode`](../poteto-mode/SKILL.md) |
| Check that the agent understood their goal and the problem before it starts | [`/pstack-cc:in-your-own-words`](../in-your-own-words/SKILL.md) |
| Get a prompt rewritten deeper, not bigger, before sending it: what a top professional would add, their raw material and methods, and an outside check. It returns the prompt and doesn't do the task | [`/pstack-cc:sharpen`](../sharpen/SKILL.md) |
| Learn the expert words for what they're building, including words borrowed from neighboring fields, with every cited source checked, and get their description rewritten with them | [`/pstack-cc:reframe`](../reframe/SKILL.md) |
| Know how code works now, or where new code should live | [`/pstack-cc:how`](../how/SKILL.md) |
| Know why code is shaped this way, or where a number came from | [`/pstack-cc:why`](../why/SKILL.md) |
| Understand a change or subsystem, explained plainly | [`/pstack-cc:teach`](../teach/SKILL.md) |
| Catch up on their own recent work on a topic | [`/pstack-cc:recall`](../recall/SKILL.md) |
| Catch up on what changed in this chat since their last message, in plain words and small visuals, with every item waiting on them listed and decidable from the reply alone | [`/pstack-cc:ketchup`](../ketchup/SKILL.md) |
| Catch up like `/pstack-cc:ketchup`, in a short subtitled video of slides, with the waiting calls as text under it | [`/pstack-cc:ketchup-video`](../ketchup-video/SKILL.md) |
| Know what a small diff could break outside itself | [`/pstack-cc:blast-radius`](../blast-radius/SKILL.md) |
| Settle types and module shape before code that crosses a function boundary | [`/pstack-cc:architect`](../architect/SKILL.md) |
| Get several attempts at one brief, merged into the best one | [`/pstack-cc:arena`](../arena/SKILL.md) |
| Run parallel checks over slices, or race workers, each in its own worktree | [`/pstack-cc:swarm`](../swarm/SKILL.md) |
| Have a panel of Opus and Sonnet adversaries review a diff and try to break it | [`/pstack-cc:interrogate`](../interrogate/SKILL.md) |
| Fix a bug test-first when a cheap local test exists | [`/pstack-cc:tdd`](../tdd/SKILL.md) |
| Apply TypeScript rules to `.ts` or `.tsx` work | [`/pstack-cc:typescript-best-practices`](../typescript-best-practices/SKILL.md) |
| Strip comments before review, using a reviewer that didn't write them | [`/pstack-cc:no-comments`](../no-comments/SKILL.md) |
| Strip AI slop out of a code diff before committing | [`/pstack-cc:deslop`](../deslop/SKILL.md) |
| Drive and inspect a web, IDE, or Electron UI | [`/pstack-cc:control-ui`](../control-ui/SKILL.md) |
| Drive a CLI or TUI | [`/pstack-cc:control-cli`](../control-cli/SKILL.md) |
| Clean AI tells out of prose | [`/pstack-cc:unslop`](../unslop/SKILL.md) |
| Write docs, an RFC, a README, a PR description, or a commit message to a standard | [`/pstack-cc:technical-writing`](../technical-writing/SKILL.md) |
| Hear the last reply again in plain words | [`/pstack-cc:bro`](../bro/SKILL.md) |
| Give agents a scripted way to drive the app and prove behavior | [`/pstack-cc:create-verification-skill`](../create-verification-skill/SKILL.md) |
| Bring a verification skill and its feature map back in line with the app | [`/pstack-cc:maintain-verification-skill`](../maintain-verification-skill/SKILL.md) |
| Formally verify a race, invariant, or other property that tests rarely reach | [`/pstack-cc:create-formal-verification-skill`](../create-formal-verification-skill/SKILL.md) |
| Bring a formal verification back in line after the code it covers changed, and learn whether a failure is drift or a bug | [`/pstack-cc:maintain-formal-verification-skill`](../maintain-formal-verification-skill/SKILL.md) |
| Show a TLA+ model or a Lean 4 proof as Mermaid charts, with the shortest path to each rule break or unproven gap | [`/pstack-cc:statechart`](../statechart/SKILL.md) |
| Vet a performance number before reporting or acting on it | [`/pstack-cc:benchmark-checklist`](../benchmark-checklist/SKILL.md) |
| Run a large or cross-cutting change, or one to review after stepping away | [`/pstack-cc:figure-it-out`](../figure-it-out/SKILL.md) |
| Keep a decision log during a run, and review it afterward | [`/pstack-cc:show-me-your-work`](../show-me-your-work/SKILL.md) |
| Pick a model for each role and a reasoning budget | [`/pstack-cc:setup-pstack`](../setup-pstack/SKILL.md) |
| Turn their own working habits into a personal mode skill | [`/pstack-cc:automate-me`](../automate-me/SKILL.md) |
| Turn what a finished task taught into skill edits | [`/pstack-cc:reflect`](../reflect/SKILL.md) |
| Stop agents from repeating the same mistakes in this repo | [`/pstack-cc:correct`](../correct/SKILL.md) |
| Audit agent-facing prose, replace enforceable rules with code and checks, and prune the rest by blinded ablation | [`/pstack-cc:no-prose`](../no-prose/SKILL.md) |
| Write or edit a skill | [`/pstack-cc:create-skill`](../create-skill/SKILL.md) |
| Build a page whose buttons wake a Claude Code bot on this computer, one `claude -p` run for each click | [`/pstack-cc:make-bot-ui`](../make-bot-ui/SKILL.md) |
| Find their way around pstack | `/pstack-cc:poteto-help` |

If a skill directory next to this one is missing from the table, read its frontmatter and route by its description. The `principle-*` directories are covered under principles below.

Close calls:

- `/pstack-cc:how` explains what the code does. `/pstack-cc:why` explains the reasons. `/pstack-cc:teach` runs one or both and explains the result plainly.
- `/pstack-cc:arena` gives every worker the same brief and merges the best parts. `/pstack-cc:swarm` splits work into slices or a race and returns one report.
- `/pstack-cc:interrogate` reviews the diff. `/pstack-cc:blast-radius` looks for breakage outside the diff and proves the one fact that makes the change safe.
- `/pstack-cc:recall` rebuilds context across recent chats. `/pstack-cc:ketchup` covers only this chat since the user's last message. Resuming one specific chat or branch is the Session pickup playbook.
- `/pstack-cc:figure-it-out` designs one rigorous run. The Autonomous run playbook drives one task to a finish condition.
- `/pstack-cc:correct` starts from recurring agent mistakes and encodes fixes. `/pstack-cc:no-prose` audits existing docs, rules, and skills top-down and deletes prose that fails blinded ablation.

Not in pstack:

- `/loop`, `/plan`, and `/bg` are Claude Code built-ins, so they take no prefix.
- pstack has no `/orchestrate` skill. If the slash menu shows `/orchestrate`, another plugin provides it.

Benny, which triages Slack issue reports and can reproduce and fix confirmed bugs, ships with pstack but isn't a slash skill. The user opens Claude Code in the target repository and points it at [`FOR_AGENTS.md`](../../automations/benny/FOR_AGENTS.md). Its [README](../../automations/benny/README.md) says what it needs and what it may do.

## Playbooks and principles

Playbooks are step lists inside `/pstack-cc:poteto-mode`, not skills, so they have no slash command. Inside `/pstack-cc:poteto-mode`, describing the task picks one, and these phrases name one directly:

- "babysit this pr" or "check on pr 123" runs Babysit. It drives the PR to merge-ready and stops there. It doesn't merge unless the user asks to merge, land, or ship.
- "land the stack" runs Shipping.
- "take over this branch" runs Session pickup.
- "pause safely" runs Pause safely.
- "full autopilot on this queue" runs Autopilot-full. "autopilot, don't merge" runs Autopilot-stack.
- "run the eval playbook" runs Eval.

Without `/pstack-cc:poteto-mode`, a phrase such as "babysit this pr" is an ordinary request, and no playbook runs. The Playbooks section of [`poteto-mode`](../poteto-mode/SKILL.md) lists every playbook. [Guide page 6](../../docs/guide/06-verify-and-ship.md) covers opening, babysitting, and landing a PR.

pstack has no planning skill. Claude Code's plan mode (`/plan`) works alongside it. For work that spans phases or stacked PRs, asking `/pstack-cc:poteto-mode` for a plan runs the [Multi-phase plan playbook](../poteto-mode/playbooks/multi-phase-plan.md), which writes the plan and doesn't implement it. For a design question, the Prototype playbook or `/pstack-cc:architect` settles it in code first.

Principles are one-rule skills that `/pstack-cc:poteto-mode` reads and cites in its replies. The user rarely invokes one. They steer with the names instead, as in "apply prove it works. show me the real output." Typing `/pstack-cc:principle-<name>` still loads one on demand. [Guide page 8](../../docs/guide/08-principles.md) lists them.

## Leave a run going

[Guide page 7](../../docs/guide/07-overnight.md) has the contract to send and everything to set up first. Read it, then answer the part they asked about. Say that a background `/loop` run has been tested live in pstack-cc for ten minutes, not a whole night, and that it needs Claude Code 2.1.281 or later:

- **Keep working after the terminal closes.** Trust the folder, start in a permission mode that fits the work, such as `claude --permission-mode auto` and never a bypass, send the task with `/pstack-cc:poteto-mode`, then type `/bg`. The computer stays on and awake.
- **See how it's going.** `claude agents` lists every background session, and `claude attach <id>` opens one. For a run with PR owners, `scripts/pstack-run status` in the plugin's folder, run from the user's repository, shows each owner and verifier. Give the user its absolute path, two folders up from this file's folder. The logs and trails are in `.audit/` in the repository's main checkout. What `pstack-run` needs to continue a session is in `~/.local/state/pstack-cc/` (or under `$XDG_STATE_HOME`), and nothing cleans that up. The sessions it starts are refused plain edits to that folder, though a command that hides the path gets past. `pstack-run --help` has the rest.
- **What the done check is.** A command the root of an unattended run sets for itself with `pstack-run done-check set`. A hook runs it when the session tries to finish, and sends the session back to work until it passes. The command has 540 seconds. After eight blocks in a row with no tool call between them, Claude Code ends the turn anyway. It needs Bun 1.3.3 or later. It belongs to one session id, and `/bg` and `/clear` each start a new one and drop it. So the order is: send the contract, type `/bg`, then the root sets the check, or sets it again if it already had one. A session-start hook reminds it when the check was set in the same folder, with the router off too. The user doesn't set it. They state a finish condition that can pass or fail.
- **Stop it.** Reply to the root in `claude agents` and say stop. It clears its done check and stands its owners down. `claude stop` on the root alone leaves them running.

## Fix a run that went wrong

| Symptom | Fix |
|---|---|
| The mode stopped applying after a few turns | Type `/pstack-cc:poteto-mode` again, and start each task with it. To have it on from the first message, start the session with `claude --agent pstack-cc:poteto-agent`, or turn on the `router` option. |
| A skill named in the middle of a prompt didn't run | Give the full name as a separate word with no punctuation attached, or start the message with it. |
| A question got treated as the next step of the last task | Say "new task", or say the turn doesn't need the mode. |
| A new model choice had no effect | The rule from `/pstack-cc:setup-pstack` applies to new sessions. Start one. |
| Runs cost more than expected | See the cost paragraph under Get set up. |
| A skill didn't load on its own | Only `/pstack-cc:setup-pstack` loads from the user's words. The others load when the user types them or when `/pstack-cc:poteto-mode` runs them, and it doesn't run every skill. |
| Parallel agents overwrote each other | Give each agent its own worktree. |
| An overnight run moved but finished nothing | `/loop` needs a check that can pass or fail, not a duration, and it fires only while the session runs. A permission prompt holds the run too. See [guide page 7](../../docs/guide/07-overnight.md). |
| An overnight run stopped when the terminal closed | Type `/bg` after sending the task, so it runs as a background session. |
| A run stopped after a reboot | Run `claude agents` and reply to the root, such as "continue the run". It starts its loop and its owners again. |
| A session won't finish and keeps naming a done check | The check still fails. Fix what it reports, or tell the session to stop, and it clears the check. |
| The reply claims success from a green build | Ask for the real command, flow, stored value, or profile. That's the prove-it-works principle. |

For a run that drifts, [`references/prompting.md`](references/prompting.md) has one-line steers. [Guide page 10](../../docs/guide/10-recipes-and-pitfalls.md) has more pitfalls and the recipes worth copying.

## Make pstack my own

- [`/pstack-cc:automate-me`](../automate-me/SKILL.md) drafts a personal mode skill from the user's own history, to use alongside `/pstack-cc:poteto-mode`.
- [`/pstack-cc:reflect`](../reflect/SKILL.md) after a session turns its lessons into skill edits the user approves.
- `/pstack-cc:poteto-mode write a skill for <workflow>` runs the authoring playbook. The eval playbook tests a skill change blind.
- Fix a misbehaving skill in its own PR, not inside the feature work where it went wrong.

[Guide page 9](../../docs/guide/09-make-it-yours.md) covers each of these.

## Reply

Lead with the answer. Give at most one example prompt in a code block, adapted from [`references/recipes.md`](references/recipes.md) when one fits, then the quoted lines and the path of the file they came from. Keep it short unless the user asked for the whole map.
