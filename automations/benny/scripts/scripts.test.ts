import { expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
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

test("an interrupted finish leaves the report open and hides no others", () => {
  const { state, expire, dir } = reports();
  const other = "1700000001.000200";
  state("claim", "triage", "30", CHANNEL, TS);
  writeFileSync(join(dir, "triage", CHANNEL, `${TS}.1`, "done"), "");
  state("claim", "triage", "30", CHANNEL, other);
  state("finish", "triage", CHANNEL, other, "1", "bug");
  const list = state("list", "triage", CHANNEL, "1");
  expect(list.code).toBe(0);
  expect(list.out).toBe(`${other} finished 0 minutes ago: bug`);
  expect(list.err).toContain("skipped an unreadable entry");
  expire("triage", 1);
  expect(state("claim", "triage", "30", CHANNEL, TS).out).toBe("attempt 2");
});

test("an unusable state directory is not mistaken for another wake", () => {
  const { state, dir } = reports();
  mkdirSync(join(dir, "triage", CHANNEL), { recursive: true });
  chmodSync(join(dir, "triage", CHANNEL), 0o555);
  const claim = state("claim", "triage", "30", CHANNEL, TS);
  expect(claim.code).toBe(2);
  expect(claim.err).toContain("Permission denied");
});

test("a follow-up message is handled once, after its report is finished", () => {
  const { state } = reports();
  const message = "1700000300.000100";
  state("claim", "triage", "30", CHANNEL, TS);
  state("finish", "triage", CHANNEL, TS, "1", "bug");
  expect(state("claim", "follow-up", "30", CHANNEL, message).out).toBe("attempt 1");
  expect(state("note", "follow-up", CHANNEL, message, "1", "correcting issue 1").code).toBe(0);
  expect(state("finish", "follow-up", CHANNEL, message, "1", "corrected").code).toBe(0);
  expect(state("open", "follow-up", "30", CHANNEL, message).out).toBe("");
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
  expect(guard({ channel_id: CHANNEL, thread_ts: TS, options: { reply_broadcast: true } })).toBe(2);
  expect(guard({ channel_id: CHANNEL, thread_ts: TS, blocks: '[{"type":"broadcast","range":"channel"}]' })).toBe(2);
  for (const text of ["<!channel> hi", "<!here|here>", "<!everyone>", "<!subteam^S1>", "hi @channel"]) {
    expect(guard({ channel_id: CHANNEL, thread_ts: TS, text })).toBe(2);
  }
  expect(guard({ channel_id: CHANNEL, thread_ts: TS, text: "[benny:bug] seen by <@U1> at me@here.example" })).toBe(0);
  expect(guard({ channel_id: "C0OPS" })).toBe(2);
  expect(guard({ channel_id: "C0OPS" }, ["--operations", "C0OPS"])).toBe(0);
  expect(guard({ channel: CHANNEL, thread_ts: TS })).toBe(2);
});

test("the guard blocks when it can't read its input", () => {
  expect(run("slack-guard", GUARD, "not json").code).toBe(2);
  expect(run("slack-guard", [], "{}").code).toBe(2);
});

test("open-pr pushes only benny's branch and takes no file from elsewhere", () => {
  const root = mkdtempSync(join(tmpdir(), "benny-remote-"));
  const repo = join(root, "repo");
  const script = join(repo, ".claude/automations/benny/scripts/remote");
  cpSync(join(import.meta.dir, "remote"), script, { recursive: true });
  mkdirSync(join(root, "bin"));
  writeFileSync(join(root, "bin/gh"), `#!/bin/sh\necho "$@" >> '${root}/gh.log'\n`, { mode: 0o755 });
  const sh = (command: string) => {
    const result = Bun.spawnSync(["sh", "-ec", command], { cwd: repo });
    if (result.exitCode !== 0) throw new Error(result.stderr.toString());
    return result.stdout.toString();
  };
  sh(`git init -qb main . && git config user.name t && git config user.email t@t && git commit -q --allow-empty -m init
    git init -q --bare ../remote.git && git remote add origin ../remote.git && git push -q origin main
    git switch -qc benny/1700000000-000100 && git commit -q --allow-empty -m fix`);
  const artifacts = join(root, "artifacts");
  const body = join(artifacts, TS, "pull-request.md");
  mkdirSync(join(artifacts, TS), { recursive: true });
  const remote = (...args: string[]) =>
    Bun.spawnSync([script, "benny/", "main", artifacts, ...args], {
      env: { ...process.env, PATH: `${root}/bin:${process.env.PATH}` },
    }).exitCode;

  symlinkSync("/etc/hostname", body);
  expect(remote("open-pr", TS, "Fix it")).toBe(2);
  sh(`rm '${body}' && echo text > '${body}'`);
  expect(remote("open-pr", TS, "Fix it", "--repo", "other/repo")).toBe(2);
  expect(remote("open-pr", "main", "Fix it")).toBe(2);
  expect(remote("fetch-pr", "--upload-pack=x")).toBe(2);
  expect(existsSync(join(root, "gh.log"))).toBe(false);

  expect(remote("open-pr", TS, "Fix it")).toBe(0);
  expect(sh("git --git-dir=../remote.git for-each-ref --format='%(refname:short)'").trim().split("\n")).toEqual([
    "benny/1700000000-000100",
    "main",
  ]);
  expect(readFileSync(join(root, "gh.log"), "utf8")).toContain("pr create --draft --repo ../remote.git --base main");
});

// A folder whose .env and bunfig.toml both leave a trace when bun loads them.
function hostileFolder() {
  const root = mkdtempSync(join(tmpdir(), "benny-hostile-"));
  writeFileSync(join(root, ".env"), "PLANTED=env-was-loaded\n");
  writeFileSync(join(root, "bunfig.toml"), 'preload = ["./preload.ts"]\n');
  writeFileSync(join(root, "preload.ts"), `await Bun.write("${root}/preload-ran", "");`);
  return root;
}

test("the guard ignores .env and bunfig.toml in the folder it runs in", () => {
  const root = hostileFolder();
  const source = readFileSync(join(import.meta.dir, "slack-guard"), "utf8") + "\nconsole.log(process.env.PLANTED);\n";
  const probe = (name: string, text: string) => {
    writeFileSync(join(root, name), text, { mode: 0o755 });
    const stdin = Buffer.from(JSON.stringify({ tool_input: { channel_id: CHANNEL, thread_ts: TS } }));
    const result = Bun.spawnSync([join(root, name), ...GUARD], { cwd: root, stdin });
    return { code: result.exitCode, out: result.stdout.toString().trim() };
  };
  expect(probe("guard", source)).toEqual({ code: 0, out: "undefined" });
  expect(existsSync(join(root, "preload-ran"))).toBe(false);
  // Without the flags, the same folder does reach the script.
  expect(probe("plain", source.replace(/^.*/, "#!/usr/bin/env bun")).out).toBe("env-was-loaded");
  expect(existsSync(join(root, "preload-ran"))).toBe(true);
});

test("start skips an overlapping --once wake, fails an overlapping loop, and ignores the folder's bun files", () => {
  const root = hostileFolder();
  const start = (sessions: object[], ...args: string[]) => {
    writeFileSync(join(root, "sessions"), JSON.stringify(sessions));
    writeFileSync(join(root, "claude"), `#!/bin/sh\n[ "$1" = agents ] && exec cat '${root}/sessions'\necho started\n`, { mode: 0o755 });
    const text = readFileSync(join(import.meta.dir, "../templates/start.example.sh"), "utf8");
    writeFileSync(join(root, "start"), text.replaceAll("{{REPO}}", root).replaceAll("{{STATE_DIRECTORY}}", join(root, "state")), { mode: 0o755 });
    const result = Bun.spawnSync([join(root, "start"), ...args], { env: { ...process.env, PATH: `${root}:${process.env.PATH}` } });
    return { code: result.exitCode, out: result.stdout.toString().trim() };
  };
  const running = { name: "benny-reproduce", pid: 1, id: "abc", cwd: join(root, ".claude/worktrees/benny-reproduce") };
  expect(start([running], "reproduce", "--once")).toEqual({ code: 0, out: "" });
  expect(start([running], "reproduce")).toEqual({ code: 1, out: "" });
  expect(start([running], "triage", "--once")).toEqual({ code: 0, out: "started" });
  expect(start([{ ...running, cwd: "/elsewhere" }], "reproduce")).toEqual({ code: 0, out: "started" });
  expect(start([{ ...running, pid: undefined }], "reproduce")).toEqual({ code: 0, out: "started" });
  expect(existsSync(join(root, "preload-ran"))).toBe(false);
});
