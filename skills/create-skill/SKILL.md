---
name: create-skill
description: "Make a new skill or edit an existing one: pick where it lives, write the frontmatter and body, test it when its output can be checked, and validate it. Use for /pstack-cc:create-skill, \"make a skill for this\", \"turn this into a skill\", or \"change the X skill\"."
disable-model-invocation: true
---

# Create a skill

Write or edit one skill and leave it passing its check.

The [Authoring a skill playbook](../poteto-mode/playbooks/authoring-a-skill.md) and this skill split the work. This skill does the playbook's steps 1 to 3: write, validate, test. The playbook owns the writing bar (its "When in doubt, delete" paragraph), the PR and the reply. If another skill or the playbook sent you here, go back to it after step 5. If the user ran this skill directly, read the playbook for the bar and the reply, then stop after step 5 and offer its **Opening a PR** step.

## 1. Find out what the skill is for

Get three things from the conversation and the repo: the task, the words a user would say to ask for it, and what a good result looks like. Ask only for what you cannot find.

Look for an existing skill that already covers it, and edit that one instead of adding a second.

When editing, read the whole skill first, with the files it links and the skills that name it. Change what was asked and keep the rest in its own words. If you rename it, update every link to it.

## 2. Place it

| Who it is for | Path |
| --- | --- |
| One repo | `.claude/skills/<name>/SKILL.md` |
| The user, in every project | `~/.claude/skills/<name>/SKILL.md` |
| A plugin's users | `<plugin>/skills/<name>/SKILL.md` |

Default to the repo. Put the skill's folder directly under `skills/`. Claude Code does not load one inside a category folder, such as `.claude/skills/<category>/<name>/`.

Check that the name is free. A personal skill hides a project skill with the same name.

Never edit a copy under `~/.claude/plugins/cache/`. Edit the plugin's source, or copy the skill to one of the first two paths and edit that.

## 3. Write the frontmatter

The `---` is the first line of the file.

- `name`: lowercase words joined by hyphens, the same as the folder name. `name` sets the command, so a different one gives the skill two names.
- `description`: what the skill does, then when to use it, in the user's own words. Put the main use first, because the listing cuts it at 1,536 characters. Write placeholders as `[name]`, since angle brackets show up escaped.
- `disable-model-invocation: true`: for a skill with side effects, or one the user starts. Claude then does not see the description or start the skill on its own, and another skill runs it by reading its `SKILL.md`. Leave it out when Claude should pick the skill up by itself. In a plugin, do what its other skills do.

Keep `description` one YAML scalar. Put it in double quotes with inner quotes escaped as `\"`, or use `description: >-` with every following line indented. When the YAML does not parse, the skill still loads but loses every field, including `disable-model-invocation`.

Add another field only when the skill needs it, with its exact name from the [frontmatter reference](https://code.claude.com/docs/en/skills#frontmatter-reference). Claude Code ignores a misspelled field without an error.

## 4. Write the body

Hold every line to the playbook's bar.

- Write for an agent that reads it cold, mid-task. Give it steps in order, with the real commands and paths.
- Say how the agent knows it is done.
- Keep `SKILL.md` under 500 lines. Move long reference material to files beside it, and link each one with when to read it.
- Make a script for work that comes out the same every time. Make it executable and show the command that runs it.

## 5. Check it

Run `claude plugin validate`. It prints each fault with its file. Fix and rerun until your skill has none.

**In a plugin**, run it on the plugin's root and find your skill under `Provides`. A skill missing from that list is in the wrong place.

```bash
claude plugin validate --strict <plugin>
```

**Outside a plugin**, run it on the `skills` folder that holds your skill. The skill's own folder fails with `No manifest found`.

```bash
claude plugin validate --strict .claude/skills
```

`--strict` also fails on a missing frontmatter block or description. It covers every skill in the folder, so report a fault in someone else's skill and leave it alone.

The command passes a wrong `name`, a dead link, and a skill in a category folder, and outside a plugin it does not list what it read. Check those yourself, with `skill` set to the folder you chose in step 2 (`$HOME` for `~`):

```bash
skill=".claude/skills/<name>"
ls "$skill/SKILL.md"
grep -x "name: ${skill##*/}" "$skill/SKILL.md" || echo "name does not match the folder"
sed '/^ *```/,/^ *```/d; s/`[^`]*`//g' "$skill/SKILL.md" |
  grep -oE '\]\([^):#]+[)#]' | sed 's/^](//; s/[)#]$//' |
  while read -r f; do [ -e "$skill/$f" ] || echo "missing: $f"; done
```

**Test and iterate** only when the output can be checked, such as a file, a command's result or a fixed format. Skip it for style and taste.

1. Write two or three prompts a user would really send, each with the result you expect.
2. Give each prompt to a fresh subagent in a scratch folder, with the path of the `SKILL.md` to follow. Use the `model` and `effort` of the `swarm workers` line in `~/.claude/rules/pstack-models.md` (default `sonnet medium`; for `inherit`, omit both). Run one prompt without the skill too. If that result is as good, the skill is not earning its place.
3. Compare what came back with what you expected. Fix the skill, not the prompt, and run the failed ones again.

Validate again after the last edit. A new or edited skill outside a plugin shows up in the running session. If it does not, the user types `/reload-skills`. For a plugin, the user types `/reload-plugins`.
