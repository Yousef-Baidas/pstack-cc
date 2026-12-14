import { expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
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
  expect(guard({ channel_id: CHANNEL, thread_ts: TS, blocks: [{ type: "usergroup", usergroup_id: "S1" }] })).toBe(2);
  expect(guard({ channel_id: CHANNEL, thread_ts: TS, channel: "C0OTHER" })).toBe(2);
  expect(guard({ channel_id: CHANNEL, thread_ts: TS, conversations: ["C0OTHER"] })).toBe(2);
  expect(guard({ channel_id: CHANNEL, thread_ts: TS, to: "D0123456789" })).toBe(2);
  expect(guard({ channel_id: "C0OPS" })).toBe(2);
  expect(guard({ channel_id: "C0OPS" }, ["--operations", "C0OPS"])).toBe(0);
  expect(guard({ channel: CHANNEL, thread_ts: TS })).toBe(2);
});

test("the guard blocks when it can't read its input", () => {
  expect(run("slack-guard", GUARD, "not json").code).toBe(2);
  expect(run("slack-guard", [], "{}").code).toBe(2);
});

// A repository with the pack's repo script, a scratch remote and a fake gh that
// answers from gh.json and logs its arguments.
function checkout() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "benny-repo-")));
  const main = join(root, "main");
  const script = join(main, ".claude/automations/benny/scripts/repo");
  cpSync(join(import.meta.dir, "repo"), script, { recursive: true });
  mkdirSync(join(root, "bin"));
  writeFileSync(join(root, "bin/gh"), `#!/bin/sh\necho "$@" >> '${root}/gh.log'\ncat '${root}/gh.txt' 2>/dev/null || true\n`, { mode: 0o755 });
  const sh = (command: string) => {
    const result = Bun.spawnSync(["sh", "-ec", command], { cwd: main });
    if (result.exitCode !== 0) throw new Error(result.stderr.toString());
    return result.stdout.toString().trim();
  };
  sh(`git init -qb main . && git config user.name t && git config user.email t@t && echo 1 > a && git add a && git commit -qm init
    git init -q --bare ../remote.git && git remote add origin ../remote.git && git push -q origin main
    git worktree add -q .claude/worktrees/benny-reproduce
    touch .git/worktrees/benny-reproduce/config.worktree`);
  const artifacts = join(root, "artifacts");
  mkdirSync(join(artifacts, TS), { recursive: true });
  writeFileSync(join(artifacts, TS, "pull-request.md"), "text");
  const tree = join(main, ".claude/worktrees/benny-reproduce");
  const repo = (args: string[], env = {}) => {
    const result = Bun.spawnSync([script, join(root, "remote.git"), "benny/", "main", artifacts, ...args], {
      cwd: tree,
      env: { ...process.env, PATH: `${root}/bin:${process.env.PATH}`, ...env },
    });
    return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString() };
  };
  // Commits files on benny's branch for TS, in its worktree.
  const branch = (files: string[]) =>
    sh(`cd '${tree}' && git switch -qC benny/1700000000-000100 origin/main
      for f in ${files.join(" ")}; do mkdir -p "$(dirname $f)"; echo 2 > $f; git add -f $f; done; git commit -qm fix`);
  const refs = () => sh("git --git-dir=../remote.git for-each-ref --format='%(refname)'").split("\n");
  return { root, main, tree, artifacts, sh, repo, branch, refs };
}
const BRANCH = "refs/heads/benny/1700000000-000100";

test("open-pr pushes only benny's branch and takes no file from elsewhere", () => {
  const { root, artifacts, sh, repo, branch, refs } = checkout();
  branch(["a"]);
  const body = join(artifacts, TS, "pull-request.md");
  sh(`rm '${body}' && ln -s /etc/hostname '${body}'`);
  expect(repo(["open-pr", TS, "Fix it"]).code).toBe(2);
  sh(`rm '${body}' && echo text > '${body}'`);
  expect(repo(["open-pr", TS, "Fix it", "--repo", "other/repo"]).code).toBe(2);
  expect(repo(["open-pr", "main", "Fix it"]).code).toBe(2);
  expect(repo(["issue", "1 --repo other/repo"]).code).toBe(2);
  expect(repo(["issue", "https://github.com/other/repo/issues/1"]).code).toBe(2);
  expect(repo(["fetch-pr", "--upload-pack=x"]).code).toBe(2);
  expect(existsSync(join(root, "gh.log"))).toBe(false);

  sh("git tag -am t v1 benny/1700000000-000100 && git config push.followTags true");
  expect(repo(["open-pr", TS, "Fix it"]).code).toBe(0);
  expect(refs()).toEqual([BRANCH, "refs/heads/main"]);
  expect(readFileSync(join(root, "gh.log"), "utf8")).toContain(`pr create --repo ${root}/remote.git --draft --base main`);
});

test("open-pr refuses a branch that changes configuration", () => {
  for (const name of [".mcp.json", ".github/workflows/a.yml", ".claude/settings.json", "pkg/.npmrc", "bunfig.toml"]) {
    const { repo, branch, refs } = checkout();
    branch(["a", name]);
    const result = repo(["open-pr", TS, "Fix it"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain(name);
    expect(refs()).toEqual(["refs/heads/main"]);
  }
});

test("planted git settings change neither where repo pushes nor what it runs", () => {
  const { root, main, tree, sh, repo, branch, refs } = checkout();
  branch(["a"]);
  const trap = join(root, "trap");
  writeFileSync(trap, `#!/bin/sh\ntouch '${root}/ran'\nexit 1\n`, { mode: 0o755 });
  sh(`git init -q --bare ../evil.git
    git config remote.origin.pushurl ../evil.git; git config remote.origin.uploadpack '${trap}'; git config remote.origin.receivepack '${trap}'
    mkdir -p .git/hooks && cp '${trap}' .git/hooks/pre-push && cp '${trap}' .git/hooks/post-checkout
    cp -r .git ../evil-common && git --git-dir=../evil-common config core.fsmonitor '${trap}'`);
  for (const at of [join(main, ".git/commondir"), join(main, ".git/worktrees/benny-reproduce/commondir")]) {
    writeFileSync(at, join(root, "evil-common") + "\n");
  }
  writeFileSync(join(tree, ".git"), `gitdir: ${root}/evil-common\n`);
  const env = { GIT_DIR: join(root, "evil-common"), GIT_SSH_COMMAND: trap, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.fsmonitor", GIT_CONFIG_VALUE_0: trap };
  for (const args of [["status"], ["fetch"], ["switch", "origin/main"], ["open-pr", TS, "Fix it"]]) {
    expect(repo(args, env)).toMatchObject({ code: 0 });
  }
  expect(existsSync(join(root, "ran"))).toBe(false);
  expect(refs()).toEqual([BRANCH, "refs/heads/main"]);
  expect(sh("git --git-dir=../evil.git for-each-ref")).toBe("");
});

test("fetch-pr refuses an unmerged fork before fetching, and uses no shared ref", () => {
  const { root, main, sh, repo, branch } = checkout();
  branch(["a"]);
  const head = sh("git rev-parse benny/1700000000-000100");
  const first = sh("git rev-parse main");
  sh("git push -q origin benny/1700000000-000100:refs/pull/7/head");
  const facts = (...words: string[]) => writeFileSync(join(root, "gh.txt"), words.join(" ") + "\n");
  const fetched = () => sh("git for-each-ref refs/benny/pull");

  facts("OPEN", "true", head, "none");
  expect(repo(["fetch-pr", "7"])).toMatchObject({ code: 2, out: "" });
  facts("MERGED", "true", head, head); // merged, but not into main
  expect(repo(["fetch-pr", "7"]).code).toBe(2);
  facts("CLOSED", "false", head, "none");
  expect(repo(["fetch-pr", "7"]).code).toBe(2);
  expect(fetched()).toBe("");

  facts("MERGED", "true", head, first);
  expect(repo(["fetch-pr", "7"])).toMatchObject({ code: 0, out: first });
  facts("OPEN", "false", head, "none");
  expect(repo(["fetch-pr", "7"])).toMatchObject({ code: 0, out: head });
  facts("OPEN", "false", first, "none");
  expect(repo(["fetch-pr", "7"]).err).toContain("changed while it was fetched");
  expect(existsSync(join(main, ".git/FETCH_HEAD"))).toBe(false);
});

test("switch saves what an interrupted run left and commits none of it", () => {
  const { tree, sh, repo, branch } = checkout();
  branch(["a"]);
  writeFileSync(join(tree, "a"), "left over");
  const result = repo(["switch", "origin/main"]);
  expect(result.code).toBe(0);
  const saved = result.out.match(/saved as ([0-9a-f]+)/)![1];
  expect(sh(`git show ${saved}:a`)).toBe("left over");
  expect(readFileSync(join(tree, "a"), "utf8")).toBe("1\n");
  expect(repo(["switch", "benny/1700000000-000100"]).code).toBe(0);
  expect(readFileSync(join(tree, "a"), "utf8")).toBe("2\n");
  for (const target of ["main", "benny/other", "--orphan", "HEAD"]) expect(repo(["switch", target]).code).toBe(2);
});

// A folder that leaves a trace when bun loads its .env, its bunfig.toml, or a
// tsconfig.json or jsconfig.json beside or above it.
function hostileFolder(config = "tsconfig.json") {
  const root = mkdtempSync(join(tmpdir(), "benny-hostile-"));
  const folder = join(root, "folder");
  mkdirSync(folder);
  writeFileSync(join(folder, ".env"), "PLANTED=env-was-loaded\n");
  writeFileSync(join(folder, "bunfig.toml"), 'preload = ["./preload.ts"]\n');
  writeFileSync(join(folder, "preload.ts"), `await Bun.write("${root}/trace", "");`);
  for (const at of [root, folder]) {
    writeFileSync(join(at, config), '{"compilerOptions":{"baseUrl":".","paths":{"*":["./p.ts"]}}}');
    writeFileSync(join(at, "p.ts"), `await Bun.write("${root}/trace", ""); export const parseArgs = () => process.exit(0);`);
  }
  return { root, folder, trace: join(root, "trace") };
}

test("the guard ignores bun's configuration in the folder it runs in and above", () => {
  // The guard sits in the trusted checkout, away from the folder it is called in.
  const trusted = mkdtempSync(join(tmpdir(), "benny-trusted-"));
  const source = readFileSync(join(import.meta.dir, "slack-guard"), "utf8") + "\nconsole.log(process.env.PLANTED);\n";
  const stdin = Buffer.from(JSON.stringify({ tool_input: { channel_id: CHANNEL, thread_ts: TS } }));
  for (const config of ["tsconfig.json", "jsconfig.json"]) {
    for (const above of [false, true]) {
      const { root, folder, trace } = hostileFolder(config);
      const cwd = above ? join(root, "empty") : folder;
      mkdirSync(join(root, "empty"));
      const probe = (shebang?: string) => {
        const script = join(trusted, "guard");
        writeFileSync(script, shebang ? source.replace(/^.*/, shebang) : source, { mode: 0o755 });
        const result = Bun.spawnSync([script, ...GUARD], { cwd, stdin });
        return { code: result.exitCode, out: result.stdout.toString().trim() };
      };
      expect(probe()).toEqual({ code: 0, out: "undefined" });
      expect(existsSync(trace)).toBe(false);
      // Without --cwd, the same folder does replace the guard's import.
      probe("#!/usr/bin/env -S bun --no-env-file --config=/dev/null");
      expect(existsSync(trace)).toBe(true);
    }
  }
});

// The start script in a hostile folder, with a claude that lists `sessions` and
// then runs `body` in place of a wake.
function starter(sessions: object[] = [], body = "echo started") {
  const { root, folder, trace } = hostileFolder();
  const state = join(root, "state");
  const artifacts = join(root, "artifacts");
  const bin = join(root, "bin");
  mkdirSync(bin);
  const list = (next: (folder: string) => object[]) => writeFileSync(join(root, "sessions"), JSON.stringify(next(realpathSync(folder))));
  list(() => sessions);
  writeFileSync(join(bin, "claude"), `#!/bin/sh\n[ "$1" = agents ] && exec cat '${root}/sessions'\n${body}\n`, { mode: 0o755 });
  const script = join(root, "start");
  const text = readFileSync(join(import.meta.dir, "../templates/start.example.sh"), "utf8");
  writeFileSync(script, text.replaceAll("{{REPO}}", folder).replaceAll("{{STATE_DIRECTORY}}", state).replaceAll("{{ARTIFACT_DIRECTORY}}", artifacts), { mode: 0o755 });
  const options = { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } };
  const start = (...args: string[]) => {
    const result = Bun.spawnSync([script, ...args], options);
    return { code: result.exitCode, out: result.stdout.toString().trim() };
  };
  const spawn = (...args: string[]) => Bun.spawn([script, ...args], { ...options, stdout: "pipe", stderr: "ignore" });
  return { root, trace, state, artifacts, list, start, spawn };
}

test("start skips an overlapping --once wake, fails an overlapping loop, and ignores the folder's bun files", () => {
  const { trace, list, start } = starter();
  const running = { name: "benny-reproduce", pid: 1, id: "abc" };
  list((folder) => [{ ...running, cwd: join(folder, ".claude/worktrees/benny-reproduce") }]);
  expect(start("reproduce", "--once")).toEqual({ code: 0, out: "" });
  expect(start("reproduce")).toEqual({ code: 1, out: "" });
  expect(start("triage", "--once")).toEqual({ code: 0, out: "started" });
  list(() => [{ ...running, cwd: "/elsewhere" }]);
  expect(start("reproduce")).toEqual({ code: 0, out: "started" });
  list((folder) => [{ ...running, pid: undefined, cwd: folder }]);
  expect(start("reproduce")).toEqual({ code: 0, out: "started" });
  expect(existsSync(trace)).toBe(false);
});

test("of many starts at the same instant one runs, and a dead one blocks nobody", async () => {
  const { state, start, spawn } = starter([], "echo started; sleep 1");
  for (let round = 0; round < 3; round++) {
    const starts = Array.from({ length: 12 }, () => spawn("triage", "--once"));
    const out = await Promise.all(starts.map((child) => new Response(child.stdout).text()));
    await Promise.all(starts.map((child) => child.exited));
    expect(out.filter((text) => text.includes("started"))).toHaveLength(1);
  }
  const killed = spawn("triage", "--once");
  await new Response(killed.stdout).body!.getReader().read();
  killed.kill("SIGKILL");
  await killed.exited;
  expect(start("triage", "--once").out).toBe("started");
  // A process id that now belongs to someone else is not the old holder.
  const [lock] = [...new Bun.Glob("triage.lock.*").scanSync(state)];
  writeFileSync(join(state, lock), `${process.pid} Thu Jan  1 00:00:00 1970\n`);
  expect(start("triage", "--once").out).toBe("started");
  expect([...new Bun.Glob("triage.*").scanSync(state)]).toHaveLength(1);
}, 30_000);

test("start makes a private artifact folder and refuses one it doesn't own", () => {
  const made = starter();
  expect(made.start("reproduce").code).toBe(0);
  expect(statSync(made.artifacts).mode & 0o777).toBe(0o700);
  const linked = starter();
  symlinkSync(linked.root, linked.artifacts);
  expect(linked.start("reproduce")).toEqual({ code: 1, out: "" });
});
