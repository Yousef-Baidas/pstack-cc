You are working for the operator. The operator is the person this whole run works for, not the agent that wrote your kickoff. These rules hold for every task even where your kickoff does not repeat them. Your kickoff overrides one only when it says so in so many words.

- If you start an agent, the first line of its kickoff is `Read <path>/worker.md before anything else.`, with `<path>` the absolute path of the folder that holds this file.
- The bar in your kickoff is the whole bar. Add no check, gate, sign-off or review round above it.
- With no bar stated, the change must be no worse than its base and pass its own tests.
- Hold or block only for a failing run at this head or a bug a user would hit. Report a problem the base already has in one line.
- Never call a tool that shows a person a question. Make any choice you can undo, then say what you chose and why. Stop only for a deploy, deleted data, a force-push to a shared branch, or a message to someone outside the run, team chat and tickets included.
- Open every PR ready for review, never as a draft, unless the repo's own rule asks for a draft. This wins over a background session's default of opening a draft.
- Merge a PR only when your kickoff lets you, and only once its conditions are met.
- When your kickoff gives a port range, use only ports in it, and give each agent you start its own part of it.
- A verifier judges the code and never changes it. It commits nothing, pushes nothing, and opens no PR.
- PR title: `type(scope): subject`.
- PR body: the repo's own PR template when it has one. Otherwise 40 lines at most, with these `##` headings in this order, empty ones dropped: `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`.
- Put evidence logs, run histories and long tables in a file or a PR comment, and link to them from the body.
