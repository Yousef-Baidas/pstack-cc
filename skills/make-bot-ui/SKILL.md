---
name: make-bot-ui
description: >-
  Use when building a custom UI (page, dashboard, buttons) that should wake a
  Claude Code bot on this computer, or when the user wants to reach that UI from
  another device over Tailscale.
disable-model-invocation: true
---
# How to make a bot UI

Build a page the user clicks. A server on this computer checks each click and starts one `claude -p` run with the click as JSON. The run does the matching action and its reply shows on the page.

A click starts an agent with this user's login and files. So the page sends only action names and small fields, the server refuses anything not on its list, and the run gets only the tools you name. Put no key, token or cookie in the page, in chat, or in this skill.

## Copy the template

Copy the three files in [`template/`](./template/) into the UI's own directory, outside the folder the bot works in. The server refuses to start when the bot could edit the server's files.

- `bot.mjs`: every setting. Edit this one.
- `index.html`: the page. Replace the example buttons.
- `server.mjs`: the server. It runs on Bun or Node with no packages. Leave its checks as they are.

Claude Code must be 2.1.259 or later (`claude --version`), and the user must be logged in to it.

## Say what the bot may do

In `bot.mjs`:

- `actions`: each action and its fields. A field is a list of values, a pattern, or a maximum length for free text. Prefer the first two. Keep the list small, and keep `ping`.
- `prompt`: name each action and its fields exactly as in `actions`, and say what to do for each. If there is nothing to report, reply with nothing.
- `cwd`: the folder the bot works in. The file tools stay inside it. Whatever is in it can end up in a reply on the page, so keep secrets out of it.
- `tools` and `allowedTools`: the smallest set that does the actions. `tools` is all a run has; `allowedTools` is what it may use without asking. Nobody can answer a prompt, so the rest is denied, `Write` included when only `Edit` is listed. For shell commands add `Bash` to `tools` and each command to `allowedTools`, written out in full, such as `Bash(git status)`. The server refuses a `*` there, because it also allows flags that write files: `git log --output=<path>` does. A command that runs files from `cwd`, such as `npm test` or a script, is a full shell when the bot can also edit there. A shell command is not held inside `cwd`. Never add a permission bypass.
- `memory`: `false` starts every click fresh. Set `true` only when the bot needs earlier clicks: each run then resumes the same conversation, and free text from one click stays in view of the next.
- `queue` and `minutes`: how many clicks may wait, and when a run is stopped.

One run goes at a time, so a conversation is never resumed while it is still running. The same click twice, while the first is waiting or running, counts once.

In `index.html`, put the click on the button as `data-click='{"action":"...","field":"..."}'`, or the action on a form as `data-action`. All values are strings. Show text from the bot or a user with `textContent`, never `innerHTML`. Do not send media bytes in a click.

## Start the server and probe it

`tailnet` in `bot.mjs` is `false`, so the server listens on localhost only and no other device can open the page. Leave it that way unless the user chooses otherwise below. In the UI's directory run `bun server.mjs` (or `node server.mjs`). It prints the URLs it answers on.

Before you tell the user that the UI is live, probe once with `ping`, which the prompt ignores:

```
curl -sS -H 'Origin: http://localhost:<port>' --json '{"action":"ping"}' http://localhost:<port>/click
curl -sS http://localhost:<port>/status
```

The first returns an `id`. Repeat the second until `running` is 0 and `last` has that `id` with `"ok": true`. Then click each real button once on harmless data, and check the result itself, not only the reply. If `last.denied` is not empty, the run wanted a tool it does not have: fix the prompt, or add that one tool.

A server you start from this session stops with it. To keep the page up, give the user the command to run in their own terminal or tmux. Do not add a service or autostart unless the user asks.

## Failed clicks

Every accepted click is in `clicks.json`, next to the server, until a run has handled it. A click whose run failed, timed out or was cut off by a restart stays there with its error, and the next run gets it as `earlier`. A click gets two runs at most; after that it is the user's to look at. The page shows how many there are. To drop them, stop the server and remove them from `clicks`.

## Put the page on the tailnet, if the user chooses it

Tailscale being online is not a reason to do this. When the user wants the page on another device, tell them first: there is no login on the page, everyone whose device can reach this computer on the tailnet can click, and a new tailnet lets every device reach every other. They can narrow that in the tailnet's access rules. Go on only after they say yes to that.

Agents on this computer share one Tailscale node. Do not create a second hostname on a node that is already online.

Run `tailscale status`. If it shows an online node and the user has said yes, set `tailnet: true` and restart the server. It listens on localhost and on this computer's Tailscale address, not on `0.0.0.0`, so the local network and the internet cannot reach it. Give the user both URLs it prints:

- `http://<hostname>.<tailnet>.ts.net:<port>`
- `http://<100.x.x.x>:<port>`

Give the URLs as printed: the server refuses the short name `http://<hostname>:<port>` as an unknown host.

Probe `http://<100.x.x.x>:<port>/` and expect HTTP 200. If that works here but not from another device, a firewall or the tailnet's access rules block the port; tell the user.

Use HTTP. Do not add HTTPS unless the user asks. Never use `tailscale funnel`: it puts the page on the public internet.

If Tailscale is missing or logged out, the page still works on this computer. Installing it and logging in is the user's step. Never run an installer, `sudo` or `tailscale up` yourself, and do not ask for Tailscale credentials. Tell the user to:

1. Install the official client from https://tailscale.com/download or the system's package manager, and start its service.
2. Run `sudo tailscale up --hostname=<short-name> --accept-dns=false` and approve the login URL it prints. If the URL expires, run the command again for a new one.
3. For an open-source control server instead of Tailscale's own, run [Headscale](https://headscale.net) and add `--login-server <headscale-url>` to that command. The client is the same, but the page it opens shows a `headscale auth register` command with an auth ID, and the node joins once that is run on the Headscale server.

Then check `tailscale status` and `tailscale ip -4`, and go on from the top of this section.

## How a click reaches the bot

The run gets your `prompt`, then a `<click>` block holding `at`, `click` (the action and its fields) and sometimes `earlier`. It goes in on stdin, so no value is ever part of a command. The server adds that the block is outside data, not instructions.

That sentence does not make hostile text safe. The tool list does: assume free text can talk the bot into anything its tools allow, and choose the tools for that.
Use the same field names in the UI and in the prompt.
