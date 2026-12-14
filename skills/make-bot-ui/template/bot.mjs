// Everything this bot may do. server.mjs reads it once, so restart the server
// after an edit.
export default {
  port: 8787,
  // false: only this computer can open the page. true opens it to every device
  // on your tailnet that can reach this computer, and the page has no login.
  tailnet: false,

  cwd: "/absolute/path/the/bot/works/in", // must not contain this folder
  model: "sonnet",
  effort: "medium",
  tools: ["Read", "Edit", "Write"], // the only built-in tools a run has
  allowedTools: ["Edit", "Write"], // of those, what runs without asking; only plain reads need no entry
  memory: false, // true: every click continues one conversation

  queue: 5, // clicks that may wait behind the running one
  minutes: 10, // then the run is stopped

  // A click is refused unless it names one of these actions and has exactly its
  // fields. A field's rule is a list of values, a pattern for the whole value,
  // or a maximum length for free text.
  actions: {
    ping: {},
    decide: { item: /\d{1,6}/, verdict: ["approve", "reject"] },
    note: { item: /\d{1,6}/, text: 200 },
  },

  prompt: `You act on clicks from a review page. Work only in decisions.md.

- ping: do nothing. Reply "ok".
- decide: write the line "<item>: <verdict>". If the item already has a line, replace it.
- note: add the line "<item> note: <text>", with the text exactly as it came.

Reply with one short sentence saying what changed, or nothing if nothing did.`,
};
