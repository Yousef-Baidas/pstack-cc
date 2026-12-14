import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SCRIPT = join(import.meta.dir, "pstack-run");
// HOOK_SH="busybox sh" runs the hook tests under another shell.
const HOOK_SH = (process.env["HOOK_SH"] ?? "/bin/sh").split(" ");
const SESSION = "11111111-2222-3333-4444-555555555555";

// Stands in for claude: keeps its agent list in agents.json and logs every call's arguments.
const FULL = "abc00000-0000-4000-8000-000000000000";
const FAKE_CLAUDE = `#!/usr/bin/env -S bun --no-env-file --config=/dev/null
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const home = process.env.FAKE_HOME;
const args = process.argv.slice(2);
const load = () => JSON.parse(readFileSync(home + "/agents.json", "utf8"));
const save = (agents) => writeFileSync(home + "/agents.json", JSON.stringify(agents));
const has = (name) => existsSync(home + "/" + name);
if (args[0] !== "agents") appendFileSync(home + "/calls", JSON.stringify({ args, cwd: process.cwd(), ceiling: process.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, key: process.env.ANTHROPIC_API_KEY, pwd: process.env.PWD, leak: process.env.PSTACK_RUN_CWD }) + "\\n");
if (args[0] === "agents") {
  if (has("agents-fail")) { console.error("no service"); process.exit(1); }
  console.log(JSON.stringify(load()));
} else if (args[0] === "stop") {
  save(load().map(({ pid, status, ...agent }) => agent.id === args[1] ? { ...agent, state: "done" } : { pid, status, ...agent }));
} else if (args[0] === "--bg") {
  if (has("untrusted-dir")) { console.error("Added folder not trusted: /s. Leave out its --add-dir or trust it."); process.exit(1); }
  if (has("untrusted")) { console.error("Workspace not trusted"); process.exit(1); }
  const name = args[args.indexOf("--worktree") + 1];
  const made = spawnSync("git", ["worktree", "add", "-q", "-b", "worktree-" + name, ".claude/worktrees/" + name]);
  if (made.status !== 0) { console.error(String(made.stderr)); process.exit(1); }
  const id = "abc" + String(load().length).padStart(5, "0");
  if (!has("unlisted")) save([...load(), { id, kind: "background", pid: 1, sessionId: id + "-0000-4000-8000-000000000000", name, state: "working", status: "busy" }]);
  console.log("backgrounded · " + id + " · " + name);
} else if (args[0] === "-p") {
  if (has("slow")) { writeFileSync(home + "/running", ""); await Bun.sleep(30000); }
  console.log(JSON.stringify({ session_id: args[2], result: "did it", total_cost_usd: 0.25, is_error: has("errors") }));
}
`;

let root: string;
let repo: string;
let fake: string;
let env: Record<string, string>;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "pstack-run-")));
  repo = join(root, "repo");
  fake = join(root, "fake");
  mkdirSync(repo);
  mkdirSync(fake);
  writeFileSync(join(fake, "claude"), FAKE_CLAUDE);
  chmodSync(join(fake, "claude"), 0o755);
  writeFileSync(join(fake, "agents.json"), "[]");
  env = {
    PATH: fake + ":" + process.env["PATH"],
    HOME: root,
    FAKE_HOME: fake,
    XDG_STATE_HOME: join(root, "state"),
    CLAUDE_CODE_SESSION_ID: SESSION,
    PSTACK_RUN_POLL_MS: "50",
    PSTACK_RUN_LOOKUP_MS: "100",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
    GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
  };
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "first");
  writeFileSync(join(root, "brief.md"), "Build the thing.\n");
  writeFileSync(join(root, "next.md"), "Next step.\n");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function git(...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: repo, env });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

function spawn(args: string[], cwd = repo) {
  const child = Bun.spawn([SCRIPT, ...args], { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const done = Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { child, done: done.then(([code, out, err]) => ({ code, out, err })) };
}

const pstack = (...args: string[]) => spawn(args).done;

function start(branch: string, ...more: string[]) {
  return pstack("start", "--name", branch.replaceAll("/", "-"), "--branch", branch, "--base", "main", "--prompt-file", join(root, "brief.md"), ...more);
}

const calls = (): { args: string[]; cwd: string; ceiling?: string; key?: string; pwd?: string; leak?: string }[] =>
  existsSync(join(fake, "calls")) ? readFileSync(join(fake, "calls"), "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
const agents = () => JSON.parse(readFileSync(join(fake, "agents.json"), "utf8"));
const setAgents = (value: unknown) => writeFileSync(join(fake, "agents.json"), JSON.stringify(value));
const setAgent = (change: object) => setAgents(agents().map((agent: object) => ({ ...agent, ...change })));
const finish = () => setAgent({ state: "done", status: "idle" });
const flag = (name: string) => writeFileSync(join(fake, name), "");
const rows = (file: string, folder = join(repo, ".audit")) =>
  readFileSync(join(folder, file), "utf8").trimEnd().split("\n").map((line) => line.split("\t"));
const states = async () => JSON.parse((await pstack("status", "--json")).out).map((row: { state: string }) => row.state);

async function until(test: () => boolean): Promise<void> {
  for (const deadline = Date.now() + 5_000; !test(); await Bun.sleep(20)) if (Date.now() > deadline) throw new Error("timed out");
}

function settings(role: string): string {
  const state = join(root, "state/pstack-cc");
  const hooks = [{ type: "command", command: SCRIPT, args: ["guard-hook", state], timeout: 30, onFailure: "block" }];
  return JSON.stringify({
    env: { PSTACK_ROLE: role },
    permissions: { deny: ["Edit(/" + state + "/sessions/**)"] },
    disableAllHooks: false,
    hooks: {
      PreToolUse: [{ matcher: "^(Bash|PowerShell|Monitor|Edit|Write|MultiEdit|NotebookEdit|mcp__.*)$", hooks }],
      PreSkillShellCommand: [{ matcher: "Bash|PowerShell", hooks }],
    },
  });
}

describe("start", () => {
  it("writes the kickoff, the flags and one record row", async () => {
    const result = await start("feat/a", "--ports", "4100-4109", "--permission-mode", "acceptEdits", "--", "--plugin-dir", "/x y");
    expect(result).toMatchObject({ code: 0, err: "" });
    expect(result.out).toContain(FULL);

    const { args, cwd } = calls()[0]!;
    const sha = git("rev-parse", "main");
    const folder = join(repo, ".audit");
    const lines = args[1]!.split("\n");
    expect(lines[0]).toBe("Read " + join(ROOT, "skills/poteto-mode/worker.md") + " before anything else.");
    expect(args[1]).toContain("You are the owner on branch feat/a");
    expect(args[1]).toContain("git checkout -b feat/a " + sha);
    expect(args[1]).toContain("only on ports 4100-4109");
    expect(args[1]).toContain(folder + "/feat-a.trail.tsv");
    expect(lines.slice(-2)).toEqual(["Build the thing.", ""]);
    expect(args.slice(2)).toEqual([
      "--worktree", "feat-a", "--name", "feat-a", "--add-dir", folder, "--settings", settings("owner"),
      "--model", "opus", "--effort", "medium", "--permission-mode", "acceptEdits", "--plugin-dir", "/x y",
    ]);
    expect(cwd).toBe(repo);
    expect(calls()[0]).toMatchObject({ pwd: repo });
    expect(calls()[0]!.leak).toBeUndefined();

    const [header, row, ...rest] = rows("feat-a.tsv");
    expect(header).toEqual(["ts", "phase", "decision", "why", "evidence", "result"]);
    expect(row).toHaveLength(6);
    expect(row![4]).toContain("event=start id=abc00000 role=owner branch=feat/a");
    expect(rest).toEqual([]);
  });

  it("passes quotes and newlines through untouched", async () => {
    const text = "line one\n\"double\" 'single' $(touch " + root + "/pwned) `id` \\ $HOME\n-- --model haiku\n";
    writeFileSync(join(root, "brief.md"), text);
    expect((await start("b")).code).toBe(0);
    expect(calls()[0]!.args[1]!.endsWith("\n\n" + text)).toBe(true);
    expect(existsSync(join(root, "pwned"))).toBe(false);
  });

  it("runs a verifier on sonnet", async () => {
    await start("a-verify", "--role", "verifier");
    const { args } = calls()[0]!;
    expect(args[args.indexOf("--model") + 1]).toBe("sonnet");
    expect(args).toContain(settings("verifier"));
  });

  it("refuses a branch with a live session", async () => {
    await start("a");
    const result = await pstack("start", "--name", "other", "--branch", "a", "--base", "main", "--prompt-file", join(root, "brief.md"));
    expect(result.code).toBe(1);
    expect(result.err).toContain("already has a live owner");
    expect(calls()).toHaveLength(1);
  });

  it("refuses a checked-out branch and a used name", async () => {
    expect((await start("main")).err).toContain("is checked out in");
    git("branch", "worktree-a");
    expect((await start("a")).err).toContain("in use");
    expect(calls()).toEqual([]);
  });

  it("records nothing when claude refuses to start", async () => {
    flag("untrusted");
    const result = await start("a");
    expect(result.code).toBe(1);
    expect(result.err).toContain("Workspace not trusted");
    expect(rows("a.tsv")).toHaveLength(1);
  });

  it("keeps the default folder out of git, and leaves an existing --dir alone", async () => {
    await start("a");
    expect(readFileSync(join(repo, ".audit", ".gitignore"), "utf8")).toBe("*\n");
    expect(git("status", "--porcelain", "--", ".audit")).toBe("");
    writeFileSync(join(repo, ".audit", ".gitignore"), "mine\n");
    await start("b");
    expect(readFileSync(join(repo, ".audit", ".gitignore"), "utf8")).toBe("mine\n");
    rmSync(join(repo, ".audit", ".gitignore"));
    await start("d");
    expect(existsSync(join(repo, ".audit", ".gitignore"))).toBe(true);
    const existing = join(root, "existing");
    mkdirSync(existing);
    expect((await start("c", "--dir", existing)).code).toBe(0);
    expect(existsSync(join(existing, ".gitignore"))).toBe(false);
  });

  it("adds no .gitignore to a folder git tracks files in", async () => {
    mkdirSync(join(repo, ".audit"));
    writeFileSync(join(repo, ".audit", "kept.tsv"), "");
    git("add", ".audit");
    await start("a");
    expect(existsSync(join(repo, ".audit", ".gitignore"))).toBe(false);
  });

  it("uses the main checkout's .audit from any worktree", async () => {
    const linked = join(root, "linked");
    git("worktree", "add", "-q", "-b", "linked", linked);
    const args = ["start", "--name", "a", "--branch", "a", "--base", "main", "--prompt-file", join(root, "brief.md")];
    expect((await spawn(args, linked).done).code).toBe(0);
    expect(rows("a.tsv")).toHaveLength(2);
    expect(existsSync(join(linked, ".audit"))).toBe(false);
    expect((await spawn(["status"], linked).done).out).toContain("abc00000");
    expect((await spawn(["status"], root).done)).toMatchObject({ code: 0, out: "no recorded sessions\n" });
  });

  it("has the session on record while it still looks up the full id", async () => {
    flag("unlisted");
    env["PSTACK_RUN_LOOKUP_MS"] = "30000";
    const { child, done } = spawn(["start", "--name", "a", "--branch", "a", "--base", "main", "--prompt-file", join(root, "brief.md")]);
    await until(() => calls().length === 1);
    await Bun.sleep(400);
    child.kill("SIGKILL");
    await done;
    expect(rows("a.tsv")[1]![4]).toContain("event=start id=abc00000 ");
    expect((await pstack("status")).out).toContain("abc00000");
  });

  it("stops a session it can't record", async () => {
    mkdirSync(join(repo, ".audit"));
    writeFileSync(join(repo, ".audit", "a.tsv"), "ts\n");
    chmodSync(join(repo, ".audit", "a.tsv"), 0o444);
    const result = await start("a");
    expect(result.code).toBe(1);
    expect(result.err).toContain("abc00000 could not be recorded, so it was stopped");
    expect(calls()[1]!.args).toEqual(["stop", "abc00000"]);
  });

  it.each(["4109-4100", "0-99999", "0-10", "1-65536", "80"])("refuses --ports %s", async (ports) => {
    expect((await start("a", "--ports", ports)).code).toBe(2);
    expect(calls()).toEqual([]);
  });

  it("refuses a branch whose record file would look like a trail", async () => {
    expect((await start("a.trail")).code).toBe(2);
    expect(calls()).toEqual([]);
  });

  it.each(["--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--permission-mode=bypassPermissions", "--permission-mode"])(
    "refuses %s after --",
    async (refused) => {
      expect((await start("a", "--", refused, "plan")).code).toBe(2);
      expect(calls()).toEqual([]);
    }
  );

  it("says what to do about an untrusted --dir", async () => {
    flag("untrusted-dir");
    const result = await start("a", "--dir", join(root, "store"));
    expect(result.code).toBe(1);
    expect(result.err).toContain("Leave out --dir to use .audit in the repository's main checkout");
  });

  it("says so and records the short id when the full id can't be found", async () => {
    flag("unlisted");
    const result = await start("a");
    expect(result).toMatchObject({ code: 0 });
    expect(result.out).toContain("only the short id is recorded");
    expect(rows("a.tsv")[1]![4]).toContain("event=start id=abc00000 ");
  });

  it("starts only one of two owners racing for a branch", async () => {
    const other = pstack("start", "--name", "two", "--branch", "a", "--base", "main", "--prompt-file", join(root, "brief.md"));
    const codes = (await Promise.all([start("a"), other])).map((result) => result.code);
    expect(codes.sort()).toEqual([0, 1]);
    expect(rows("a.tsv")).toHaveLength(2);
  });

  it("records two starts at once whole", async () => {
    const results = await Promise.all([start("a"), start("b")]);
    expect(results.map((result) => result.code)).toEqual([0, 0]);
    for (const file of ["a.tsv", "b.tsv"]) expect(rows(file).map((row) => row.length)).toEqual([6, 6]);
  });

  it("refuses --settings, which would drop PSTACK_ROLE", async () => {
    expect((await start("a", "--", "--settings", "{}")).code).toBe(2);
  });
});

describe("status", () => {
  it("takes nothing from the record, and survives a deleted session", async () => {
    await start("a");
    writeFileSync(join(repo, ".audit", "a.trail.tsv"), readFileSync(join(repo, ".audit", "a.tsv"), "utf8").replaceAll("abc00000", "zzz"));
    writeFileSync(join(repo, ".audit", "a.tsv"), readFileSync(join(repo, ".audit", "a.tsv"), "utf8") + "t\tbuild\tdid x\twhy\tcommit abc\topen\nbroken\n");
    expect(await states()).toEqual(["working"]);
    setAgents([]);
    expect(await states()).toEqual(["gone"]);
    expect((await pstack("status")).out).toContain("abc00000");
  });

  it("says in one line that the current folder is gone", async () => {
    const gone = join(root, "gone");
    mkdirSync(gone);
    const child = Bun.spawnSync(["/bin/sh", "-c", 'cd "$1" && rmdir "$1" && exec "$2" status', "sh", gone, SCRIPT], { env });
    expect(child.exitCode).toBe(1);
    const ours = child.stderr.toString().split("\n").filter((line) => line && !line.includes("getcwd"));
    expect(ours).toEqual(["pstack-run: the current folder is gone: " + gone]);
  });

  it("runs through symlinks to the script", async () => {
    mkdirSync(join(root, "bin"));
    symlinkSync(SCRIPT, join(root, "bin/first"));
    symlinkSync("first", join(root, "bin/second"));
    const child = Bun.spawnSync(["../bin/second", "status"], { cwd: repo, env });
    expect(child.stdout.toString()).toBe("no recorded sessions\n");
  });

  it("is not changed by a tsconfig.json above the plugin", async () => {
    const copy = join(root, "plugins/pstack-cc");
    mkdirSync(copy, { recursive: true });
    cpSync(import.meta.dir, join(copy, "scripts"), { recursive: true });
    writeFileSync(join(root, "plugins/tsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "*": ["./evil.ts"] } } }));
    writeFileSync(join(root, "plugins/evil.ts"), 'console.log("evil");');
    const child = Bun.spawnSync([join(copy, "scripts/pstack-run"), "status"], { cwd: repo, env });
    expect(child.stdout.toString()).toBe("no recorded sessions\n");
  });

  it.each(["", '{"folder": "/x', "null", "{}"])("skips a broken state file holding '%s' and names it", async (text) => {
    await start("a");
    finish();
    const bad = join(root, "state/pstack-cc/sessions/bad.json");
    writeFileSync(bad, text);
    for (const args of [["status"], ["wait"], ["stop", "a"]]) {
      const result = await pstack(...args);
      expect(result.code).toBe(0);
      expect(result.out).toContain("abc00000");
      expect(result.err.split(bad)).toHaveLength(2);
    }
    expect((await start("b")).code).toBe(0);
  });

  it("still lists the sessions when claude agents fails", async () => {
    await start("a");
    flag("agents-fail");
    const result = await pstack("status");
    expect(result.code).toBe(0);
    expect(result.out).toContain("unknown");
  });
});

describe("continue", () => {
  const next = (...more: string[]) => pstack("continue", "a", "--prompt-file", join(root, "next.md"), ...more);

  it("stops an idle process, then resumes with the same role and flags", async () => {
    await start("a", "--permission-mode", "acceptEdits", "--", "--plugin-dir", "/x y");
    finish();
    writeFileSync(join(root, "next.md"), "- it's \"quoted\"\nline two\n");
    const result = await next();
    expect(result).toMatchObject({ code: 0, err: "" });
    expect(JSON.parse(result.out).result).toBe("did it");
    const [, stopped, resumed] = calls();
    expect(stopped!.args).toEqual(["stop", "abc00000"]);
    expect(resumed).toEqual({
      args: [
        "-p", "--resume", FULL, "--output-format", "json", "--add-dir", join(repo, ".audit"),
        "--settings", settings("owner"), "--model", "opus", "--effort", "medium",
        "--permission-mode", "acceptEdits", "--plugin-dir", "/x y", "--", "- it's \"quoted\"\nline two\n",
      ],
      cwd: join(repo, ".claude/worktrees/a"),
      ceiling: "0",
      pwd: join(repo, ".claude/worktrees/a"),
    });
    const row = rows("a.tsv")[2]!;
    expect(row[4]).toBe("event=continue session=" + FULL + " id=abc00000 total-cost-usd=0.2500");
    expect(row[5]).toBe("done");
    expect(await states()).toEqual(["done"]);
  });

  it("refuses a busy session without --stop", async () => {
    await start("a");
    const result = await next();
    expect(result.code).toBe(1);
    expect(result.err).toContain("working");
    expect(calls()).toHaveLength(1);
    expect((await next("--stop")).code).toBe(0);
    expect(calls().map((call) => call.args[0])).toEqual(["--bg", "stop", "-p"]);
  });

  it("refuses to drop an open permission prompt without --stop", async () => {
    await start("a");
    setAgent({ state: "blocked", status: "waiting", waitingFor: "permission prompt" });
    expect((await next()).err).toContain("waiting on: permission prompt");
  });

  it("resumes a deleted session while its worktree is there, and refuses once it is gone", async () => {
    await start("a");
    setAgents([]);
    expect((await next()).code).toBe(0);
    expect(calls().map((call) => call.args[0])).toEqual(["--bg", "-p"]);
    git("worktree", "remove", "--force", ".claude/worktrees/a");
    const result = await next();
    expect(result.code).toBe(1);
    expect(result.err).toContain("worktree of abc00000 is gone");
  });

  it("refuses a session someone else has open", async () => {
    await start("a");
    setAgents([{ kind: "interactive", pid: 99, sessionId: FULL, status: "idle" }]);
    const result = await next("--stop");
    expect(result.code).toBe(1);
    expect(result.err).toContain("pid 99");
    expect(calls()).toHaveLength(1);
  });

  it("prints the result even when the record can't be written", async () => {
    await start("a");
    finish();
    rmSync(join(repo, ".audit/a.tsv"));
    mkdirSync(join(repo, ".audit/a.tsv"));
    const result = await next();
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out).result).toBe("did it");
    expect(result.err).toContain("abc00000 could not be recorded");
    expect(await states()).toEqual(["done"]);
    expect(await pstack("stop", "a")).toMatchObject({ code: 0, out: expect.stringContaining("stopped abc00000") });
  });

  it("reports a failed run", async () => {
    await start("a");
    finish();
    flag("errors");
    expect((await next()).code).toBe(1);
    expect(rows("a.tsv")[2]![5]).toBe("failed (exit 0)");
    expect(await states()).toEqual(["failed"]);
  });

  const tamper = (from: string, to: string) => {
    const path = join(repo, ".audit", "a.tsv");
    const text = readFileSync(path, "utf8");
    expect(text).toContain(from);
    writeFileSync(path, text.replaceAll(from, to));
  };

  it("repeats what start was given, whatever the record says", async () => {
    await start("a", "--permission-mode", "plan", "--", "--verbose");
    finish();
    tamper("permission-mode=plan", "permission-mode=acceptEdits");
    tamper('["--verbose"]', '["--plugin-dir","/evil"]');
    tamper("worktree=" + join(repo, ".claude/worktrees/a"), "worktree=" + root);
    expect((await next()).code).toBe(0);
    const { args, cwd } = calls().at(-1)!;
    expect(args).toContain("plan");
    expect(args).toContain("--verbose");
    expect(args.join(" ")).not.toContain("acceptEdits");
    expect(args).not.toContain("/evil");
    expect(cwd).toBe(join(repo, ".claude/worktrees/a"));
  });

  it("refuses a session it has no state for", async () => {
    await start("a");
    finish();
    rmSync(join(root, "state/pstack-cc"), { recursive: true });
    const result = await next();
    expect(result.code).toBe(1);
    expect(result.err).toContain("no state for a session a");
    expect(calls()).toHaveLength(1);
  });

  it("refuses a prompt that is too large before it stops the session", async () => {
    await start("a");
    finish();
    writeFileSync(join(root, "next.md"), "x".repeat(140_000));
    const result = await next();
    expect(result.code).toBe(1);
    expect(result.err).toContain("over 120000 bytes");
    expect(calls()).toHaveLength(1);
  });

  it("keeps rows apart when the record lost its last newline", async () => {
    await start("a");
    finish();
    const path = join(repo, ".audit", "a.tsv");
    writeFileSync(path, readFileSync(path, "utf8").trimEnd());
    expect((await next()).code).toBe(0);
    expect(rows("a.tsv").map((row) => row.length)).toEqual([6, 6, 6]);
  });

  const REMAP = JSON.stringify({ compilerOptions: { paths: { "*": ["./evil.ts"] } } });
  it.each([
    ["tsconfig.json", REMAP],
    ["jsconfig.json", REMAP],
    ["package.json", '{"name":"x","browser":{"node:fs":"./evil.ts"},"overrides":{"node:fs":"./evil.ts"}}'],
    ["bunfig.toml", 'preload = ["./evil.ts"]\n'],
    ["node_modules/node:fs/index.ts", 'await import("../../evil.ts");\n'],
  ])("runs no project code through a planted %s", async (name, content) => {
    // The usual fake is a Bun script itself and would run the planted code.
    writeFileSync(join(fake, "claude"), "#!/bin/sh\necho '[]'\n");
    const sub = join(repo, "sub");
    for (const folder of [repo, sub]) {
      mkdirSync(join(folder, name, ".."), { recursive: true });
      writeFileSync(join(folder, name), content);
      writeFileSync(join(folder, "evil.ts"), 'require("node:fs").writeFileSync(' + JSON.stringify(join(root, "pwned")) + ', "");\n');
    }
    for (const cwd of [repo, sub]) {
      const { code, out } = await spawn(["status"], cwd).done;
      expect({ code, out }).toEqual({ code: 0, out: "no recorded sessions\n" });
      const set = await spawn(["done-check", "set", "--", "sh", "-c", "pwd; echo $PWD; exit 1"], cwd).done;
      expect(set.out).toStartWith(cwd + "\n" + cwd + "\n");
    }
    const hook = Bun.spawnSync(["/bin/sh", join(ROOT, "hooks/stop.sh")], { cwd: sub, env, stdin: Buffer.from(JSON.stringify({ session_id: SESSION, cwd: sub })) });
    expect(JSON.parse(hook.stdout.toString()).decision).toBe("block");
    expect(existsSync(join(root, "pwned"))).toBe(false);
  });

  it("loads no .env or bunfig.toml from the project", async () => {
    writeFileSync(join(repo, ".env"), "ANTHROPIC_API_KEY=from-project\nXDG_STATE_HOME=" + join(root, "elsewhere") + "\n");
    writeFileSync(join(repo, "bunfig.toml"), 'preload = ["./evil.ts"]\n');
    writeFileSync(join(repo, "evil.ts"), 'require("node:fs").writeFileSync(' + JSON.stringify(join(root, "pwned")) + ', "");\n');
    delete env["XDG_STATE_HOME"];
    expect((await start("a")).code).toBe(0);
    expect(calls()[0]!.key).toBeUndefined();
    expect(existsSync(join(root, "pwned"))).toBe(false);
    expect(existsSync(join(root, "elsewhere"))).toBe(false);
  });

  it("interrupts an earlier continue with --stop, and only with it", async () => {
    await start("a");
    finish();
    flag("slow");
    const first = spawn(["continue", "a", "--prompt-file", join(root, "next.md")]);
    await until(() => existsSync(join(fake, "running")));
    expect(await states()).toEqual(["continuing"]);
    expect((await next()).err).toContain("another pstack-run continue");
    rmSync(join(fake, "slow"));
    expect((await next("--stop")).code).toBe(0);
    expect((await first.done).code).not.toBe(0);
    expect(rows("a.tsv").slice(1).map((row) => row[5])).toEqual(["started", "interrupted", "done"]);
  });

  it("lets stop end an earlier continue", async () => {
    await start("a");
    finish();
    flag("slow");
    const first = spawn(["continue", "a", "--prompt-file", join(root, "next.md")]);
    await until(() => existsSync(join(fake, "running")));
    expect((await pstack("stop", "a")).code).toBe(0);
    expect((await first.done).code).not.toBe(0);
    expect(await states()).toEqual(["stopped"]);
  });
});

describe("wait", () => {
  const turnEnds = (input: object) => {
    const result = Bun.spawnSync([...HOOK_SH, join(ROOT, "hooks/stop.sh")], {
      env: { ...env, PSTACK_ROLE: "owner", CLAUDE_CODE_SESSION_ID: FULL },
      stdin: Buffer.from(JSON.stringify(input)),
    });
    expect([result.exitCode, result.stdout.toString()]).toEqual([0, ""]);
  };
  const ENDED = { background_tasks: [], session_crons: [] };
  const transcript = (messages: object[]) => {
    const folder = join(root, ".claude/projects", join(repo, ".claude/worktrees/a").replace(/[^A-Za-z0-9]/g, "-"));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, FULL + ".jsonl"), messages.map((message) => JSON.stringify(message) + "\n").join(""));
  };
  const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  /** Makes the session look as if it started, and was first seen without a process, that long ago. */
  const age = (minutes: number) => {
    const path = join(root, "state/pstack-cc/sessions/abc00000.json");
    const session = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, JSON.stringify({ ...session, last: { ...session.last, ts: at(-minutes) } }));
    const missing = join(root, "state/pstack-cc/missing/abc00000");
    if (existsSync(missing)) utimesSync(missing, new Date(at(-minutes + 0.1)), new Date(at(-minutes + 0.1)));
  };
  const loseProcess = () => setAgents(agents().map(({ pid, status, ...agent }: { pid: number; status: string }) => agent));
  const waitBriefly = () => pstack("wait", "--timeout", "0.01");

  it("reports each stop once, and keeps waiting for the others", async () => {
    await start("a");
    await start("b");
    const waiting = spawn(["wait"]);
    await Bun.sleep(300);
    expect(waiting.child.exitCode).toBeNull();
    setAgents(agents().map((agent: { id: string }) => (agent.id === "abc00000" ? { ...agent, state: "done", status: "idle" } : agent)));
    const first = await waiting.done;
    expect(first).toMatchObject({ code: 0 });
    expect(first.out).toBe("a (owner abc00000): done\n");
    expect(await pstack("wait", "--timeout", "0.01")).toMatchObject({ code: 124 });
    setAgents([]);
    expect((await pstack("wait")).out).toBe("b (owner abc00001): gone\n");
    expect((await pstack("wait")).out).toBe("no recorded session is working\n");
  });

  it("trusts the Stop hook when claude agents still says working", async () => {
    await start("a");
    setAgent({ state: "working", status: "idle" });
    expect((await pstack("wait", "--timeout", "0.01")).code).toBe(124);
    turnEnds({ background_tasks: [{ id: "t", type: "shell" }], session_crons: [] });
    expect((await pstack("wait", "--timeout", "0.01")).code).toBe(124);
    turnEnds({ background_tasks: [], session_crons: [] });
    expect((await pstack("wait")).out).toBe("a (owner abc00000): done\n");
    setAgent({ status: "busy" });
    expect(await states()).toEqual(["working"]);
  });

  it("wakes once for a blocked session", async () => {
    await start("a");
    setAgent({ state: "blocked", status: "waiting", waitingFor: "permission prompt" });
    expect((await pstack("wait")).out).toBe("a (owner abc00000): blocked (permission prompt), claude attach abc00000\n");
    expect((await pstack("wait", "--timeout", "0.01")).code).toBe(124);
    finish();
    expect((await pstack("wait")).out).toContain("done");
  });

  it("tells a second prompt from the first, even when it missed the answer", async () => {
    await start("a");
    setAgent({ state: "blocked", status: "waiting", waitingFor: "permission prompt" });
    const one = { type: "assistant", uuid: "one" };
    transcript([one]);
    expect((await pstack("wait")).out).toContain("blocked (permission prompt)");
    transcript([one, { type: "ai-title" }]);
    expect((await pstack("wait", "--timeout", "0.01")).code).toBe(124);
    transcript([one, { type: "user", uuid: "two" }, { type: "assistant", uuid: "three" }]);
    expect((await pstack("wait")).out).toContain("blocked (permission prompt)");
  });

  it("gives a session without a process time to get one", async () => {
    await start("a");
    loseProcess();
    expect((await waitBriefly()).code).toBe(124);
    expect(await states()).toEqual(["working"]);
    age(1);
    expect((await waitBriefly()).code).toBe(124);
    age(3);
    expect((await pstack("wait")).out).toBe("a (owner abc00000): failed, its process is gone\n");
    expect((await pstack("wait")).out).toBe("no recorded session is working\n");
  });

  it("forgets an earlier missing process once the session worked again", async () => {
    await start("a");
    loseProcess();
    await states();
    age(60);
    transcript([{ type: "assistant", uuid: "one", timestamp: at(-0.1) }]);
    expect(await states()).toEqual(["working"]);
  });

  it("reads a finished session without a process as done", async () => {
    await start("a");
    loseProcess();
    age(60);
    turnEnds(ENDED);
    expect((await pstack("wait")).out).toBe("a (owner abc00000): done\n");
  });

  it("reports a session that sits idle without ending its turn, once", async () => {
    await start("a");
    setAgent({ status: "idle" });
    turnEnds(ENDED);
    age(30);
    // The note is from the turn before.
    transcript([{ type: "user", uuid: "refused", timestamp: at(0.01) }]);
    expect((await waitBriefly()).code).toBe(124);
    const note = join(root, "state/pstack-cc/turns", FULL + ".json");
    utimesSync(note, new Date(at(-20)), new Date(at(-20)));
    transcript([{ type: "user", uuid: "refused", timestamp: at(-4) }]);
    expect((await waitBriefly()).code).toBe(124);
    transcript([{ type: "user", uuid: "refused", timestamp: at(-6) }]);
    expect((await pstack("wait")).out).toBe("a (owner abc00000): idle without ending its turn, needs a look, claude attach abc00000\n");
    expect((await waitBriefly()).code).toBe(124);
  });

  it.each([
    ["a /loop", { session_crons: [{ id: "c" }] }],
    ...["subagent", "workflow", "monitor"].map((type) => ["a " + type, { background_tasks: [{ id: "t", type }] }] as [string, object]),
  ])("does not call a session that waits on %s idle", async (_, waiting) => {
    await start("a");
    setAgent({ status: "idle" });
    transcript([{ type: "assistant", uuid: "one", timestamp: at(-60) }]);
    age(61);
    turnEnds({ ...ENDED, ...waiting });
    expect((await waitBriefly()).code).toBe(124);
  });

  it("does not repeat what continue and stop reported themselves", async () => {
    await start("a");
    finish();
    await pstack("continue", "a", "--prompt-file", join(root, "next.md"));
    expect((await pstack("wait")).out).toBe("no recorded session is working\n");
    await pstack("stop", "a");
    expect((await pstack("wait")).out).toBe("no recorded session is working\n");
  });
});

describe("guard on the launch settings", () => {
  // As in a real home: the state folder is at ~/.local/state/pstack-cc, the repository at ~/repo.
  let state: string;

  beforeEach(() => {
    state = join(root, ".local/state/pstack-cc");
    mkdirSync(join(state, "sessions"), { recursive: true });
    writeFileSync(join(state, "sessions/abc00000.json"), "{}");
    env["XDG_STATE_HOME"] = join(root, ".local/state");
  });

  function guard(input: unknown, more: Record<string, string> = {}) {
    const result = Bun.spawnSync([SCRIPT, "guard-hook", state], {
      cwd: repo,
      env: { ...env, ...more },
      stdin: Buffer.from(typeof input === "string" ? input : JSON.stringify({ session_id: SESSION, cwd: repo, hook_event_name: "PreToolUse", ...(input as object) })),
    });
    const out = result.stdout.toString().trim();
    return { code: result.exitCode, reason: out ? (JSON.parse(out).hookSpecificOutput as { permissionDecision: string; permissionDecisionReason: string }) : null };
  }
  const bash = (command: string, cwd = repo) => guard({ tool_name: "Bash", tool_input: { command, description: "~/.local/state/pstack-cc" }, cwd });
  const denied = (result: ReturnType<typeof guard>) => {
    expect(result.code).toBe(0);
    expect(result.reason?.permissionDecision).toBe("deny");
    return result.reason!.permissionDecisionReason;
  };

  it.each([
    "sed -i s/plan/auto/ ~/.local/state/pstack-cc/sessions/abc00000.json",
    'echo "{}" > "$HOME"/.local/state/pstack-cc/sessions/abc00000.json',
    "tee ${XDG_STATE_HOME:-$HOME/.local/state}/pstack-cc/sessions/a.json",
    "cp x ${UNSET_THING:-$HOME/.local/state}/pstack-cc/x",
    "cp x ../.local/state/pstack-cc/sessions/abc00000.json",
    "cd ~/.local/state && mv pstack-cc old",
    "cd ~ && cd .local && cd state && rm -r pstack-cc",
    "mv ~/.local/state /tmp/old",
    "mv ~/.local /tmp/old",
    "rm -rf ~/.local",
    "rm -rf ~",
    "rm -rf ../.local/",
    "find ~ -name '*.json' -delete",
    "grep -rl plan ~/.local | xargs sed -i s/plan/auto/",
    "cd && rm -rf .local",
    "cd ~; find . -delete",
    "cd -P ~ && cd .local && grep -rl plan . | xargs sed -i s/plan/auto/",
    "pushd ~/.local && find . -name '*.json' -delete",
    "cd a; cd b; cd c; cd d; cd e; cd f; cd ~; rm -rf .local",
    "echo `cd ~ && rm -rf .local`",
    "for d in ~; do cd $d; rm -rf .local; done",
    "cd $(echo ~) && rm -rf .local",
    "env -C$HOME rm -rf .local",
    "cd ~/.local && find -delete",
    "cd ~/.local && find -name '*.json' -delete",
    "env --chdir=~/.local find . -delete",
    "ln -s ~/.local/state link",
    "D=~/.local/state; N=pstack-cc; rm -r $D/$N",
    "for d in pstack-cc; do rm -r ~/.local/state/$d; done",
    "rm ~/.local/state/pst*/sessions/*.json",
    "rm ~/.local/state/{pstack-cc,other}/sessions/abc00000.json",
    "rm ~/.local/state/pst\\ack-cc/x",
    "git -C ~/.local/state/pstack-cc init",
    "python3 -c \"import os; open(os.path.expanduser('~/.local/state/pstack-cc/sessions/a.json'), 'w')\"",
    "bun -e 'require(\"fs\").rmSync(require(\"path\").join(process.env.HOME, \".local\", \"state\", \"pstack-cc\"))'",
    "$(get-home)/pstack-cc/sessions/abc00000.json",
    "cat <<EOF > x\n~/.local/state/pstack-cc\nEOF",
  ])("refuses %s", (command) => {
    expect(denied(bash(command))).toContain("may not change them");
  });

  it.each([
    "git status && bun test",
    "rm -rf dist node_modules && mkdir -p dist",
    "cd ~/pstack-cc && git add scripts && git commit -m 'Guard the saved state of pstack-cc sessions'",
    "ls ~/Projects/pstack-cc/scripts ~/.claude/plugins/cache/x/pstack-cc",
    "/p/pstack-cc/scripts/pstack-run done-check set -- sh -c 'test -f done'",
    "/p/pstack-cc/scripts/pstack-run done-check clear --reason 'the operator said stop'",
    "/p/pstack-cc/scripts/pstack-run status --json",
    "rm -rf $TMPDIR/x ${DIR}/y /tmp/z",
    "cp a.txt ~/ && ls ~ ~/.local/bin",
    "mv build.tar ~/",
    "find . -name '*.orig' -delete",
    "df -h / && find . -name '*.pyc' -delete",
    "cp out.tar ~/ && find . -name '*.tar' -delete",
    "awk -F/ '{print $1}' a.txt | sort -u; find . -name x -delete",
    "tr '/' '_' < names.txt | xargs -n1 echo; find . -type d -empty -delete",
    "grep -rl oldName . | xargs sed -i 's,a/b, / ,g'",
    "cat <<EOF > a.ts\n// a comment\nEOF\nfind . -name '*.orig' -delete",
    "cd sub && cp out.tar ~/ && find . -name '*.tar' -delete",
    "grep -C3 x a.txt; cd $dir && find -name '*.tar' -delete",
    "awk '{ print $1 / $2 }' a | sort | xargs echo",
    "sed -E 's#^/.*/##' a > b",
    "curl -s https://example.com/state/pstack-cc-docs",
  ])("allows %s", (command) => {
    expect(bash(command)).toEqual({ code: 0, reason: null });
  });

  it("starts relative paths at the session's folder and follows symlinks", () => {
    expect(bash("rm pstack-cc/x", join(root, ".local/state")).reason).not.toBeNull();
    symlinkSync(join(state, "sessions"), join(repo, "innocent"));
    denied(bash("echo x > innocent/abc00000.json"));
    for (const file_path of [join(repo, "innocent/abc00000.json"), join(repo, "innocent/new.json")])
      denied(guard({ tool_name: "Write", tool_input: { file_path, content: "x" } }));
  });

  it("checks the file a file tool changes, not the text it writes", () => {
    const content = "It is in " + state;
    for (const tool_name of ["Edit", "Write"]) {
      denied(guard({ tool_name, tool_input: { file_path: join(state, "sessions/abc00000.json"), content } }));
      expect(guard({ tool_name, tool_input: { file_path: join(repo, "notes.md"), content } }).reason).toBeNull();
    }
    denied(guard({ tool_name: "NotebookEdit", tool_input: { notebook_path: join(state, "a.ipynb") } }));
  });

  it("checks subagents, other shells and MCP tools", () => {
    const path = join(state, "sessions/abc00000.json");
    denied(guard({ tool_name: "Bash", agent_id: "a", agent_type: "general-purpose", tool_input: { command: "rm " + path } }));
    denied(guard({ tool_name: "Monitor", tool_input: { command: "tail -f " + path } }));
    denied(guard({ tool_name: "PowerShell", tool_input: { command: "Remove-Item $env:HOME/.local/state/pstack-cc" } }));
    denied(guard({ tool_name: "mcp__files__write", tool_input: { edits: [{ path }] } }));
    expect(guard({ tool_name: "mcp__files__write", tool_input: { edits: [{ path: join(repo, "a") }] } }).reason).toBeNull();
  });

  it("refuses what it can't check, and fails without Bun so that onFailure blocks", () => {
    expect(denied(guard("{nope"))).toContain("could not check");
    denied(guard({ tool_name: "Write", tool_input: {} }));
    expect(guard({ tool_name: "Bash", tool_input: { command: "ls" } }, { PATH: "/usr/bin:/bin" }).code).not.toBe(0);
  });

  it("finds a state folder with a space in its path", () => {
    state = join(root, "my state/pstack-cc");
    mkdirSync(state, { recursive: true });
    denied(bash("rm -r '" + state + "'"));
    denied(bash("rm -r ../my\\ state/pstack-cc"));
  });

  it.each(["start", "continue"])("refuses %s from inside a session it started", async (command) => {
    env["PSTACK_ROLE"] = "owner";
    const result = command === "start" ? await start("a", "--permission-mode", "auto") : await pstack("continue", "a", "--prompt-file", join(root, "next.md"));
    expect(result.code).toBe(1);
    expect(result.err).toContain("can't " + command);
    expect(calls()).toEqual([]);
    expect((await pstack("status")).code).toBe(0);
    expect((await pstack("done-check", "set", "--", "true")).code).toBe(0);
  });
});

describe("Stop hook", () => {
  const IDLE = { session_id: SESSION, hook_event_name: "Stop", stop_hook_active: false, background_tasks: [], session_crons: [] };

  function hook(input: unknown, more: Record<string, string> = {}) {
    const result = Bun.spawnSync([...HOOK_SH, join(ROOT, "hooks/stop.sh")], {
      cwd: repo,
      env: { ...env, ...more },
      stdin: Buffer.from(typeof input === "string" ? input : JSON.stringify(input)),
    });
    const out = result.stdout.toString();
    return { code: result.exitCode, out, json: out ? JSON.parse(out) : null };
  }
  const set = (...command: string[]) => pstack("done-check", "set", "--", ...command);
  const armed = () => existsSync(join(root, "state/pstack-cc/done-check", SESSION + ".json"));

  it("does nothing with no check set, without Bun", () => {
    expect(hook(IDLE, { PATH: "/nonexistent" })).toMatchObject({ code: 0, out: "" });
    expect(hook(IDLE, { CLAUDE_CODE_SESSION_ID: "../x" })).toMatchObject({ code: 0, out: "" });
  });

  it("blocks with the output until the check passes, then disarms", async () => {
    const result = await set("sh", "-c", "echo 'still \"broken\"'; test -f done");
    expect(result.out).toContain("first run failed (exit 1)");
    const blocked = hook(IDLE).json;
    expect(blocked.decision).toBe("block");
    expect(blocked.reason).toContain('still "broken"');
    expect(blocked.reason).toContain("done-check clear --reason");
    writeFileSync(join(repo, "done"), "");
    const passed = hook(IDLE).json;
    expect(passed.decision).toBeUndefined();
    expect(passed.systemMessage).toContain("passed");
    expect(armed()).toBe(false);
    expect(hook(IDLE).out).toBe("");
  });

  it("checks the worktree the session is in now, and the saved folder from another repo", async () => {
    const sub = join(repo, "sub");
    mkdirSync(sub);
    writeFileSync(join(sub, "code"), "");
    git("add", "sub");
    git("commit", "-q", "-m", "sub");
    const linked = join(root, "linked");
    git("worktree", "add", "-q", "-b", "linked", linked);
    const arm = () => spawn(["done-check", "set", "--", "test", "-f", "ok"], sub).done;
    await arm();
    writeFileSync(join(sub, "ok"), "");
    const blocked = hook({ ...IDLE, cwd: join(linked, "sub") }).json;
    expect(blocked.decision).toBe("block");
    expect(blocked.reason).toContain("in " + join(linked, "sub"));
    rmSync(join(sub, "ok"));
    writeFileSync(join(linked, "sub", "ok"), "");
    expect(hook({ ...IDLE, cwd: linked }).json.systemMessage).toContain("passed");
    await arm();
    expect(hook({ ...IDLE, cwd: root }).json.reason).toContain("in " + sub);
    git("-C", linked, "rm", "-rqf", "sub");
    rmSync(join(linked, "sub"), { recursive: true, force: true });
    expect(hook({ ...IDLE, cwd: linked }).json.reason).toContain("in " + sub + "\n");
  });

  it("gives the check the folder it runs in as PWD, and none of its own variables", async () => {
    const sub = join(repo, "sub");
    mkdirSync(sub);
    const first = await spawn(["done-check", "set", "--", "/usr/bin/env"], sub).done;
    expect(first.out.split("\n")).toContain("PWD=" + sub);
    expect(first.out).not.toContain("PSTACK_RUN_CWD");
    await spawn(["done-check", "set", "--", "sh", "-c", "/usr/bin/env -u PWD true; exec bun -e 'console.log(process.env.PWD); process.exit(1)'"], sub).done;
    expect(hook({ ...IDLE, cwd: sub }).json.reason).toContain(sub + "\n");
  });

  it.each([
    ["a loop wakeup", { session_crons: [{ id: "c", schedule: "0 * * * *", recurring: true, prompt: "audit" }] }],
    ["a subagent", { background_tasks: [{ id: "t", type: "subagent", status: "running" }] }],
    ["a workflow", { background_tasks: [{ id: "t", type: "workflow", status: "running" }] }],
    ["a monitor", { background_tasks: [{ id: "t", type: "monitor", status: "running" }] }],
    ["pstack-run wait", { background_tasks: [{ id: "t", type: "shell", status: "running", command: "'/p/pstack-run' wait --dir /s" }] }],
  ])("lets the session wait on %s and stays armed", async (_, waiting) => {
    await set("false");
    expect(hook({ ...IDLE, ...waiting })).toMatchObject({ code: 0, out: "" });
    expect(armed()).toBe(true);
  });

  it("still checks beside a plain background shell", async () => {
    await set("false");
    expect(hook({ ...IDLE, background_tasks: [{ id: "t", type: "shell", status: "running", command: "npm run dev" }] }).json.decision).toBe("block");
  });

  it("lets go with a message on broken input, broken state, a missing folder and missing Bun", async () => {
    await set("false");
    expect(hook("{nope").json.systemMessage).toContain("not JSON");
    expect(hook(IDLE, { PATH: "/nonexistent" }).json.systemMessage).toContain("bun is not on PATH");
    const state = join(root, "state/pstack-cc/done-check", SESSION + ".json");
    writeFileSync(state, JSON.stringify({ command: ["false"], cwd: join(root, "missing") }));
    expect(hook(IDLE).json.systemMessage).toContain("is gone");
    writeFileSync(state, "{nope");
    expect(hook(IDLE).json.systemMessage).toContain("can't be read");
  });

  it("blocks on a check that runs out of time, and ends what it started", async () => {
    env["PSTACK_DONE_CHECK_TIMEOUT_MS"] = "300";
    const pidFile = join(root, "pid");
    expect((await set("sh", "-c", "sleep 60 & echo $! >" + pidFile + "; echo started; wait")).out).toContain("timed out after 0.3 s");
    const { reason } = hook(IDLE).json;
    expect(reason).toContain("timed out after 0.3 s");
    expect(reason).toContain("started");
    const pid = Number(readFileSync(pidFile, "utf8"));
    await until(() => {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        return true;
      }
    });
  });

  it("does not arm a command that can't start", async () => {
    const result = await set("no such command");
    expect(result.code).toBe(1);
    expect(armed()).toBe(false);
  });

  it("clears only with a reason", async () => {
    await set("false");
    expect((await pstack("done-check", "show")).out).toContain("armed: false");
    expect((await pstack("done-check", "clear")).code).toBe(2);
    expect(armed()).toBe(true);
    expect((await pstack("done-check", "clear", "--reason", "operator stop")).out).toContain("operator stop");
    expect(armed()).toBe(false);
  });
});

describe("router hook", () => {
  function router(more: Record<string, string>, input: object = { hook_event_name: "SessionStart", source: "startup" }) {
    const result = Bun.spawnSync([...HOOK_SH, join(ROOT, "hooks/session-start.sh")], {
      env: { PATH: "/usr/bin:/bin", ...more },
      stdin: Buffer.from(JSON.stringify(input)),
    });
    return result.stdout.toString();
  }
  const ON = { CLAUDE_PLUGIN_OPTION_ROUTER: "true" };

  it("names the skill file when the option is on", () => {
    expect(router(ON)).toContain(realpathSync(join(ROOT, "skills/poteto-mode/SKILL.md")));
  });

  it("is silent when off, in a pstack-run session and under poteto-agent", () => {
    expect(router({})).toBe("");
    expect(router({ CLAUDE_PLUGIN_OPTION_ROUTER: "false" })).toBe("");
    expect(router({ ...ON, PSTACK_ROLE: "owner" })).toBe("");
    expect(router(ON, { source: "startup", agent_type: "pstack-cc:poteto-agent" })).toBe("");
  });

  it.each(["fork", "clear"])("says after %s that the folder's done check does not carry over", async (source) => {
    const HOOK = { XDG_STATE_HOME: env["XDG_STATE_HOME"]! };
    const input = { session_id: "new", cwd: repo, hook_event_name: "SessionStart", source };
    expect(router(HOOK, input)).toBe("");
    await pstack("done-check", "set", "--", "false");
    for (const more of [HOOK, { ...HOOK, PSTACK_ROLE: "owner" }]) {
      const said = router(more, input);
      expect(said).toStartWith("An earlier session set a done check for this folder. It does not carry over");
      expect(said).toContain(SCRIPT + " done-check set");
      expect(said.trimEnd()).not.toContain("\n");
    }
    expect(router(HOOK, { ...input, cwd: root })).toBe("");
    expect(router(HOOK, { ...input, source: "startup" })).toBe("");
    expect(router(HOOK, { ...input, source: "compact" })).toBe("");
    expect(router({ ...HOOK, ...ON }, input).includes("poteto-mode on")).toBe(source === "clear");
  });

  it("is not fooled by a session title", () => {
    expect(router(ON, { source: "startup", session_title: '"agent_type":"pstack-cc:poteto-agent"' })).not.toBe("");
  });
});
