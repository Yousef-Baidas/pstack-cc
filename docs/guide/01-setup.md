# Set up pstack

In this page you install the plugin, pick which models pstack uses, and run your first task. Setup is one command plus a short conversation.

## Install the plugin

In a Claude Code session, run:

```text
/plugin marketplace add Yousef-Baidas/pstack-cc
```

```text
/plugin install pstack-cc@pstack-cc
```

The [README](../../README.md#install) covers access to the private repository, installing from a local folder, and updates. Then start a new session, or run `/reload-plugins` in the open one.

Claude Code prefixes plugin commands with the plugin's name, so every command in this guide starts with `/pstack-cc:`.

## Pick your models

Run:

```text
/pstack-cc:setup-pstack
```

[`/pstack-cc:setup-pstack`](../../skills/setup-pstack/SKILL.md) detects the models you have access to, asks for a reasoning budget, shows you each role (code delegates, judgment, the review panels), and asks what you want. Answer the questions. It writes `.claude/rules/pstack-models.md` in the project you run it in, a small rule that Claude Code loads into that project's sessions and every pstack skill reads. Run it once per project. Each project keeps its own choices, so commit the file.

The defaults are the `medium` budget. Code, prose, and judgment run on Opus at `medium` effort. `architect`, `blast-radius`, multi-phase plans, `figure-it-out` framing, and formal verification run on Opus at `high`, read-only readers on Sonnet at `low`, and swarm workers on Sonnet at `medium`. The review panels run one Opus and one Sonnet subagent, both at `high`. No role runs above `high`. Fable runs only when you name it for a task or after two Opus runs of the same brief fail their check. `large` raises the roles below `high` by one step and spends more tokens, so Opus at `medium` becomes Opus at `high` and a role already at `high` stays there. `small` lowers each role one step, down to `low`, and spends fewer.

Higher effort is not better by default. Use `high` only for review, security, and design.

You only override what you care about. A role with no line in the rule keeps the skill's default. To restore a default, delete that role's line. A rerun of `/pstack-cc:setup-pstack` keeps any role whose model differs from the default. When a default changes, a rule written before the change still pins the old default until you run `/pstack-cc:setup-pstack` again. That run replaces the old defaults it recognizes, tells you which, and keeps your other choices. To drop a pin it does not recognize, delete that role's line or the file first.

You might be wondering how to keep a role on your chat's own model. Set the role to `inherit` and pstack omits the subagent's `model` and `effort`, so the subagent runs on whatever your session runs on. `inherit` isn't a model name. For a panel role the value is a list, and one subagent runs per entry, so the list length sets the panel size. The judge and final-review roles are lists too, but they run one subagent, on the first entry whose model isn't the author's. Setup also configures `swarm workers`, the default model for every `/pstack-cc:swarm` worker unless a race names a model for each arm.

## Accept the verification offers, or don't

At the end of setup, `/pstack-cc:setup-pstack` looks for a way to prove app behavior in your project, either a `verify-*` skill or an existing harness. If it finds neither, it offers once to generate one with [`/pstack-cc:create-verification-skill`](../../skills/create-verification-skill/SKILL.md).

Say yes and it writes `.claude/skills/verify-<app>/`, a project-local skill that teaches agents to drive your app the way a user does. It proves the skill works once before handing it over. Say no and setup moves on. You can run `/pstack-cc:create-verification-skill` yourself any time. [Verify and ship](./06-verify-and-ship.md#create-a-project-verification-skill) covers it in depth.

If you're new to pstack, say yes. An agent that can check its own work keeps going until the check passes. An agent that can't hands every result back to you to check by hand. Of everything in this guide, the verification skill pays off the most.

Then setup offers once to generate a formal verification skill with [`/pstack-cc:create-formal-verification-skill`](../../skills/create-formal-verification-skill/SKILL.md), unless the project already has one. Tests check the cases someone thought to write. A formal verification skill checks one key property of your code, such as "a job never runs twice at once", in every case within a stated scope. Say yes when your code has concurrency, retries, a state machine, or a parser, where a bug is costly and tests rarely reach the case that breaks. Otherwise say no, and run it later if that changes. [Verify and ship](./06-verify-and-ship.md#prove-a-property-with-a-formal-verification-skill) covers it.

After setup, start a new session. The model rule applies to new sessions.

## Keep the cost in check

pstack spends extra tokens on subagents and review panels. That's the price of the rigor. To spend fewer:

- Rerun `/pstack-cc:setup-pstack` and pick a smaller reasoning budget or cheaper models. A strong model in the main chat with cheaper, faster models in the code roles is a good split.
- Set a role to `inherit` so it runs on the chat's own model, when that model is a cheaper one.
- Shorten a panel list. Each entry runs one subagent.
- Save `/pstack-cc:poteto-mode` for work that needs rigor. A small, obvious edit doesn't.

## Run your first task

Pick something real but small, and describe it the way you'd describe it to a colleague:

```text
/pstack-cc:poteto-mode add a --json flag to this command. text output stays byte-identical. verify both.
```

Watch the todo list. Its first items are the matched playbook's steps copied in, the Feature playbook for this prompt.

From here you can type normal follow-ups. The skill stays in the chat after you type it once. Type `/pstack-cc:poteto-mode` again when you start a new task, or if a long chat stops following it.

## Keep it on

Installing pstack changes nothing until you type a command. To have `/pstack-cc:poteto-mode` on from the first message of one session, run this in your shell:

```bash
claude --agent pstack-cc:poteto-agent
```

That session runs on the agent's own model, Opus. To have it on in every new session, on whatever model the session uses, turn on the plugin's `router` option:

```text
/plugin configure pstack-cc@pstack-cc
```

Turn on **Keep poteto-mode on** in the dialog, then start a new session. Each new session is then told to read the skill before its first task, so every session spends tokens on it, small ones included. Run the same command to turn it off.

Next: [Route work through `/pstack-cc:poteto-mode`](./02-poteto-mode.md).
