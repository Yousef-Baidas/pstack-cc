import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHANNEL = "C0SOURCE";
const TS = "1700000000.000100";

function run(script: string, args: string[], stdin = "") {
  const result = Bun.spawnSync([join(import.meta.dir, script), ...args], { stdin: Buffer.from(stdin) });
  return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString() };
}

function reports() {
  const dir = mkdtempSync(join(tmpdir(), "benny-state-"));
  return {
    state: (...args: string[]) => run("report-state", [dir, ...args]),
    // Ages a claim, as if its session died an hour ago.
    expire: (stage: string, attempt: number) => {
      const then = new Date(Date.now() - 3_600_000);
      utimesSync(join(dir, stage, CHANNEL, `${TS}.${attempt}`), then, then);
    },
    dir,
  };
}

test("a finished report is never open again", () => {
  const { state } = reports();
  expect(state("open", "triage", "30", CHANNEL, TS).out).toBe(TS);
  expect(state("claim", "triage", "30", CHANNEL, TS).out).toBe("attempt 1");
  expect(state("finish", "triage", CHANNEL, TS, "1", "bug").code).toBe(0);
  expect(state("open", "triage", "30", CHANNEL, TS).out).toBe("");
  expect(state("claim", "triage", "30", CHANNEL, TS).code).toBe(3);
  state("claim", "reproduce", "60", CHANNEL, TS);
  state("note", "reproduce", CHANNEL, TS, "1", "artifacts=/tmp/a");
  state("finish", "reproduce", CHANNEL, TS, "1", "reproduced");
  expect(state("show", "reproduce", CHANNEL, TS).out).toBe("attempt 1 noted: artifacts=/tmp/a\nfinished: reproduced");
  expect(state("list", "triage", CHANNEL, "1").out).toBe(`${TS} finished 0 minutes ago: bug`);
  expect(state("open", "fix", "60", CHANNEL, TS).out).toBe(TS);
});

test("overlapping wakes get one claim between them", async () => {
  const { dir } = reports();
  const wakes = Array.from({ length: 12 }, () =>
    Bun.spawn([join(import.meta.dir, "report-state"), dir, "claim", "triage", "30", CHANNEL, TS], { stderr: "ignore" }).exited,
  );
  expect((await Promise.all(wakes)).filter((code) => code === 0)).toHaveLength(1);
});

test("a dead claim is taken over with its notes, and the old attempt is fenced off", () => {
  const { state, expire } = reports();
  state("claim", "triage", "30", CHANNEL, TS);
  state("note", "triage", CHANNEL, TS, "1", "tracker=https://tracker.example/1");
  expect(state("claim", "triage", "30", CHANNEL, TS).code).toBe(3);
  expire("triage", 1);
  expect(state("claim", "triage", "30", CHANNEL, TS).out).toBe(
    "attempt 2\nattempt 1 noted: tracker=https://tracker.example/1",
  );
  expect(state("note", "triage", CHANNEL, TS, "1", "posting").code).toBe(3);
  expect(state("finish", "triage", CHANNEL, TS, "1", "bug").code).toBe(3);
});

test("a note keeps a claim alive", () => {
  const { state, expire } = reports();
  state("claim", "fix", "30", CHANNEL, TS);
  expire("fix", 1);
  state("note", "fix", CHANNEL, TS, "1", "still building");
  expect(state("claim", "fix", "30", CHANNEL, TS).code).toBe(3);
});

test("a report that keeps killing its wake is given up", () => {
  const { state, expire } = reports();
  for (const attempt of [1, 2, 3]) {
    expect(state("claim", "triage", "30", CHANNEL, TS).code).toBe(0);
    expire("triage", attempt);
  }
  const open = state("open", "triage", "30", CHANNEL, TS);
  expect(open.out).toBe("");
  expect(open.err).toContain("gave up after 3 attempts");
});

test("names that would leave the state directory are refused", () => {
  const { state, dir } = reports();
  expect(state("claim", "triage", "30", "../x", TS).code).toBe(2);
  expect(state("claim", "triage", "30", CHANNEL, "../../x").code).toBe(2);
  expect(state("claim", "other", "30", CHANNEL, TS).code).toBe(2);
  expect(existsSync(join(dir, "triage"))).toBe(false);
});

const GUARD = ["--source", CHANNEL, "--channel-key", "channel_id", "--thread-key", "thread_ts"];
const guard = (input: object, extra: string[] = []) =>
  run("slack-guard", [...GUARD, ...extra], JSON.stringify({ tool_input: input })).code;

test("the guard allows only source-thread replies and the operations channel", () => {
  expect(guard({ channel_id: CHANNEL, thread_ts: TS })).toBe(0);
  expect(guard({ channel_id: CHANNEL })).toBe(2);
  expect(guard({ channel_id: CHANNEL, thread_ts: "" })).toBe(2);
  expect(guard({ channel_id: "C0OTHER", thread_ts: TS })).toBe(2);
  expect(guard({ channel_id: CHANNEL, thread_ts: TS, reply_broadcast: true })).toBe(2);
  expect(guard({ channel_id: "C0OPS" })).toBe(2);
  expect(guard({ channel_id: "C0OPS" }, ["--operations", "C0OPS"])).toBe(0);
  expect(guard({ channel: CHANNEL, thread_ts: TS })).toBe(2);
});

test("the guard blocks when it can't read its input", () => {
  expect(run("slack-guard", GUARD, "not json").code).toBe(2);
  expect(run("slack-guard", [], "{}").code).toBe(2);
});
