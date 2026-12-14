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
  for (const text of ["DUPLICATE", "CRITICAL", "see @here/compiler"]) {
    expect(guard({ channel_id: CHANNEL, thread_ts: TS, text })).toBe(0);
    expect(guard({ channel_id: CHANNEL, thread_ts: TS, blocks: [{ type: "section", text: { type: "mrkdwn", text } }] })).toBe(0);
  }
  expect(guard({ channel_id: CHANNEL, thread_ts: TS, text: "@here / @channel." })).toBe(2);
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
    git init -q --bare ../remote.git && git remote add origin '${root}/remote.git' && git push -q origin main
    git worktree add -q --detach .claude/worktrees/benny-reproduce`);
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
      for f in ${files.map((name) => `'${name}'`).join(" ")}; do mkdir -p "$(dirname "$f")"; echo 2 > "$f"; git add -f "$f"; done; git commit -qm fix`);
  // A program that leaves a trace when anything runs it.
  const trap = join(root, "trap");
  writeFileSync(trap, `#!/bin/sh\ntouch '${root}/ran'\ncat\n`, { mode: 0o755 });
  const ran = () => existsSync(join(root, "ran"));
  const refs = () => sh("git --git-dir=../remote.git for-each-ref --format='%(refname)'").split("\n");
  return { root, main, tree, artifacts, sh, repo, branch, refs, trap, ran };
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

test("open-pr pushes a later commit to the pull request that is already open", () => {
  const { root, tree, sh, repo } = checkout();
  writeFileSync(join(tree, "a"), "first");
  repo(["commit", TS, "Fix it", "a"]);
  expect(repo(["open-pr", TS, "Fix it"]).code).toBe(0);
  writeFileSync(join(tree, "a"), "second");
  repo(["commit", TS, "Fix it better", "a"]);
  writeFileSync(join(root, "gh.txt"), "https://github.com/o/r/pull/7\n");
  const result = repo(["open-pr", TS, "Fix it"]);
  expect(result).toMatchObject({ code: 0, out: "pushed to the pull request that is already open: https://github.com/o/r/pull/7" });
  expect(sh(`git --git-dir=../remote.git show ${BRANCH}:a`)).toBe("second");
  expect(readFileSync(join(root, "gh.log"), "utf8").match(/pr create/g)).toHaveLength(1);
});

test("commit says so when git has no name or email", () => {
  const { root, tree, sh, repo } = checkout();
  writeFileSync(join(tree, "a"), "2");
  const bare = { HOME: root, XDG_CONFIG_HOME: root, EMAIL: "" };
  expect(repo(["commit", TS, "Fix it", "a"], bare).code).toBe(0);
  sh("git config --unset user.email");
  writeFileSync(join(tree, "a"), "3");
  expect(repo(["commit", TS, "Fix it", "a"], bare)).toMatchObject({ code: 2, err: expect.stringContaining("user.name and user.email") });
});

test("open-pr refuses a branch that changes configuration", () => {
  for (const name of [
    ".mcp.json", ".github/workflows/a.yml", ".claude/settings.json", "pkg/.npmrc", "bunfig.toml",
    ".github/workflows/é.yml", '.github/workflows/a"b.yml', ".circleci/config.yml", ".gitlab-ci.yml", "Jenkinsfile", "azure-pipelines.yml",
  ]) {
    const { repo, branch, refs } = checkout();
    branch(["a", name]);
    const result = repo(["open-pr", TS, "Fix it"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("configuration");
    expect(refs()).toEqual(["refs/heads/main"]);
  }
});

// Everything in repo rests on this: what git keeps in .git comes from no test run.
test("sandboxed commands can't write to .git, and the role has no git command that does", () => {
  const { permissions, sandbox } = JSON.parse(readFileSync(join(import.meta.dir, "../templates/reproduce.settings.example.json"), "utf8"));
  expect(sandbox.filesystem.denyWrite).toContain("{{REPO}}/.git");
  expect(sandbox.excludedCommands.filter((command: string) => !command.startsWith("{{REPO}}/.claude/automations/benny/scripts/"))).toEqual([]);
  expect(permissions.allow.filter((rule: string) => rule.startsWith("Bash(git"))).toEqual([]);
});

test("the environment, hooks and origin's settings change neither where repo pushes nor what it runs", () => {
  const { root, main, tree, sh, repo, branch, refs, trap, ran } = checkout();
  branch(["a"]);
  sh(`git init -q --bare ../evil.git; cp -r .git ../evil-common && git --git-dir=../evil-common config core.fsmonitor '${trap}'
    git config remote.origin.pushurl ../evil.git; git config remote.origin.uploadpack '${trap}'; git config remote.origin.receivepack '${trap}'
    mkdir -p .git/hooks && cp '${trap}' .git/hooks/pre-push && cp '${trap}' .git/hooks/post-checkout`);
  writeFileSync(join(tree, ".git"), `gitdir: ${root}/evil-common\n`);
  const env = { GIT_DIR: join(root, "evil-common"), GIT_SSH_COMMAND: trap, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.fsmonitor", GIT_CONFIG_VALUE_0: trap };
  for (const args of [["status"], ["fetch"], ["switch", "origin/main"], ["open-pr", TS, "Fix it"]]) {
    expect(repo(args, env)).toMatchObject({ code: 0 });
  }
  expect(ran()).toBe(false);
  expect(refs()).toEqual([BRANCH, "refs/heads/main"]);
  expect(sh("git --git-dir=../evil.git for-each-ref")).toBe("");
  expect(existsSync(join(main, ".git/FETCH_HEAD"))).toBe(false);
});

test("repo runs nothing that a repository planted in the worktree names", () => {
  // As a real submodule of the project, and as an entry that a test run added.
  for (const committed of [true, false]) {
    const { tree, sh, repo, trap, ran } = checkout();
    sh(`cd '${tree}' && git init -q sub && cd sub && git config user.name t && git config user.email t@t
      echo 1 > f && git add f && git commit -qm sub
      git config filter.x.clean '${trap}' && git config core.fsmonitor '${trap}' && echo '* filter=x' > .gitattributes && echo 2 > f
      cd .. && git config -f .gitmodules submodule.sub.path sub && git config -f .gitmodules submodule.sub.url x && git config -f .gitmodules submodule.sub.ignore none
      git update-index --add --cacheinfo "160000,$(git -C sub rev-parse HEAD),sub"`);
    if (committed) sh(`cd '${tree}' && git -c core.fsmonitor=false commit -qm submodule && git push -q origin HEAD:main && git update-ref refs/remotes/origin/main HEAD`);
    expect(ran()).toBe(false);
    expect(repo(["status"]).code).toBe(0);
    expect(ran()).toBe(false);
    expect(repo(["switch", "origin/main"])).toMatchObject({ code: 0 });
    writeFileSync(join(tree, "a"), "fixed");
    expect(repo(["commit", TS, "Fix a", "a"])).toMatchObject({ code: 0 });
    expect(repo(["switch", sh("git rev-list --max-parents=0 main")])).toMatchObject({ code: 0 });
    expect(ran()).toBe(false);
  }
});

test("a filter with a relative path doesn't run the worktree's copy", () => {
  const { tree, sh, repo, trap, ran } = checkout();
  sh("git config filter.y.clean ./tool && git config filter.y.smudge ./tool && git config filter.y.required true");
  for (const name of ["tool", "b"]) cpSync(trap, join(tree, name));
  writeFileSync(join(tree, ".gitattributes"), "* filter=y\n");
  writeFileSync(join(tree, "a"), "3\n"); // as long as before, so git has to read it
  expect(repo(["status"]).code).toBe(0);
  expect(ran()).toBe(false);
  expect(repo(["commit", TS, "Fix a", "a"]).err).toContain("needs a git filter");
  expect(repo(["switch", "origin/main"])).toMatchObject({ code: 0 });
  expect(ran()).toBe(false);
});

test("commit takes exactly the files it is given, onto benny's branch from the default branch", () => {
  const { root, tree, sh, repo, branch } = checkout();
  sh(`cd '${tree}' && echo 2 > a && echo 2 > b && echo 2 > stray && git add stray && ln -s / link && git init -q nested && echo 2 > nested/f && mkdir dir && ln -s '${root}' dir/out`);
  for (const name of ["stray2", "link", "link/etc/hostname", "../../../a", "/etc/hostname", "nested", ".", ":/", ".git", ".github/x", "dir/out/trap", "nested/.git/config"]) {
    expect(repo(["commit", TS, "Fix it", "a", name]).code).toBe(2);
  }
  expect(sh("git for-each-ref refs/heads/benny/")).toBe("");
  const result = repo(["commit", TS, "Fix it", "a", "b"]);
  expect(result).toMatchObject({ code: 0 });
  expect(result.out).toEndWith("M\ta\nA\tb");
  expect(sh(`cd '${tree}' && git symbolic-ref HEAD`)).toBe(BRANCH);
  expect(sh("git show --format= --name-only benny/1700000000-000100")).toBe("a\nb");
  sh(`rm '${tree}/b'`);
  expect(repo(["commit", TS, "Remove b", "b"]).out).toEndWith("D\tb");
  expect(repo(["commit", TS, "Nothing", "a"]).err).toContain("no changes");
  expect(repo(["commit", "1700000001.000100", "Fix it", "a"]).code).toBe(2);

  // A pull request's commit is no base for benny's branch.
  const other = checkout();
  other.branch(["a"]);
  other.sh(`cd '${other.tree}' && git switch -q --detach && git branch -D benny/1700000000-000100 && echo 3 > a`);
  expect(other.repo(["commit", TS, "Fix it", "a"]).err).toContain("switch to origin/main first");
});

test("fetch copes with a branch replaced by one below it", () => {
  const { sh, repo } = checkout();
  sh("git push -q ../remote.git main:refs/heads/topic");
  expect(repo(["fetch"]).code).toBe(0);
  sh("git push -q ../remote.git :topic && git push -q ../remote.git main:refs/heads/topic/x");
  expect(repo(["fetch"])).toMatchObject({ code: 0, err: "" });
});

test("prs searches this repository only", () => {
  const { root, repo } = checkout();
  const asked = (text: string) => {
    expect(repo(["prs", text]).code).toBe(0);
    return readFileSync(join(root, "gh.log"), "utf8").trim().split("\n").at(-1);
  };
  for (const text of ["cart repo:other/name", "-repo:a/b OR (org:other)", "cart\nuser:x"]) expect(asked(text)).not.toMatch(/(repo|org|user):|OR|\(/);
  expect(asked("Cart total #12")).toContain("--search=cart total  12 --json");
  expect(asked("head:benny/1700000000-000100")).toContain("--head=benny/1700000000-000100 --json");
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

test("switch starts clean, loses nothing and commits none of it", () => {
  const { root, tree, sh, repo } = checkout();
  // The target tracks .env, kept/x and deep, where the default branch has ignored files.
  sh(`cd '${tree}' && echo target > .env && mkdir kept && echo target > kept/x && echo target > deep && git add . && git commit -qm target && git push -q origin HEAD:refs/heads/target
    git switch -q --detach origin/main && printf '.env\\nkept/\\ndeps/*\\ndeep/in\\n' > .gitignore && mkdir deep && echo 1 > deep/t && mkdir d && echo 1 > d/e && git add . && git commit -qm ignore
    git push -q origin HEAD:main && git update-ref refs/remotes/origin/main HEAD`);
  const target = sh("git ls-remote origin target").slice(0, 40);
  sh(`mkdir -p '${root}/outside' && echo safe > '${root}/outside/e' && cd '${tree}'
    echo mine > .env; mkdir kept deps deps/p; echo mine > kept/x; echo mine > deps/p/i; echo '*.o' > deps/p/.gitignore; echo mine > deep/in
    echo mine > a; echo mine > ./-n; echo mine > staged; git add staged
    rm -r d; ln -s '${root}/outside' d
    mkdir -p hidden/in locked; echo '*' > hidden/in/.gitignore; echo mine > hidden/in/f; echo mine > locked/f; chmod 0 locked
    git init -q nested; echo mine > nested/f`);
  const left = (out: string) => out.match(/is now in (.*)/)?.[1];

  const first = left(repo(["switch", "origin/main"]).out)!;
  expect(repo(["status"]).out).toBe("## HEAD (no branch)");
  const at = (path: string) => readFileSync(path, "utf8").trim();
  for (const name of ["a", "-n", "staged", "hidden/in/f", "locked/f", "nested/f"]) expect(at(join(first, name))).toBe("mine");
  expect(at(join(tree, "a"))).toBe("1");
  expect(at(join(tree, "d/e"))).toBe("1");
  expect(at(join(root, "outside/e"))).toBe("safe");
  // Ignored files stay until the target has something there.
  for (const name of [".env", "kept/x", "deps/p/i", "deep/in"]) expect(at(join(tree, name))).toBe("mine");
  expect(left(repo(["switch", "origin/main"]).out)).toBeUndefined();

  const moved = repo(["switch", target]);
  expect(moved).toMatchObject({ code: 0 });
  for (const name of [".env", "kept/x", "deep/in"]) expect(at(join(left(moved.out)!, name))).toBe("mine");
  for (const name of [".env", "kept/x", "deep"]) expect(at(join(tree, name))).toBe("target");
  for (const name of ["main", "benny/other", "--orphan", "HEAD"]) expect(repo(["switch", name]).code).toBe(2);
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
// then runs `body` in place of a wake. `runsIn` is the operator's
// reproduce_runs_in; null leaves the template's line as it ships.
function starter(sessions: object[] = [], body = "echo started", runsIn: string | null = "container") {
  const { root, folder, trace } = hostileFolder();
  const state = join(root, "state");
  const artifacts = join(root, "artifacts");
  const bin = join(root, "bin");
  mkdirSync(bin);
  const list = (next: (folder: string) => object[]) => writeFileSync(join(root, "sessions"), JSON.stringify(next(realpathSync(folder))));
  list(() => sessions);
  writeFileSync(join(bin, "claude"), `#!/bin/sh\n[ "$1" = agents ] && exec cat '${root}/sessions'\n${body}\n`, { mode: 0o755 });
  const settings = join(folder, ".claude/benny/reproduce.settings.json");
  mkdirSync(join(folder, ".claude/benny"), { recursive: true });
  writeFileSync(settings, JSON.stringify({ sandbox: { filesystem: { denyWrite: [join(folder, ".git")] } } }));
  const script = join(root, "start");
  let text = readFileSync(join(import.meta.dir, "../templates/start.example.sh"), "utf8");
  expect(text).toContain('\nreproduce_runs_in="" ');
  if (runsIn !== null) text = text.replace('\nreproduce_runs_in=""', () => `\nreproduce_runs_in="${runsIn}"`);
  writeFileSync(script, text.replaceAll("{{REPO}}", folder).replaceAll("{{STATE_DIRECTORY}}", state).replaceAll("{{ARTIFACT_DIRECTORY}}", artifacts), { mode: 0o755 });
  // The caller's environment must not turn the role on.
  const options = { env: { ...process.env, reproduce_runs_in: "container", PATH: `${bin}:${process.env.PATH}` } };
  const start = (...args: string[]) => {
    const result = Bun.spawnSync([script, ...args], options);
    return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString() };
  };
  const spawn = (...args: string[]) => Bun.spawn([script, ...args], { ...options, stdout: "pipe", stderr: "ignore" });
  return { root, trace, state, artifacts, settings, list, start, spawn };
}

test("start skips an overlapping --once wake, fails an overlapping loop, and ignores the folder's bun files", () => {
  const { trace, list, start } = starter();
  const running = { name: "benny-reproduce", pid: 1, id: "abc" };
  list((folder) => [{ ...running, cwd: join(folder, ".claude/worktrees/benny-reproduce") }]);
  expect(start("reproduce", "--once")).toMatchObject({ code: 0, out: "" });
  expect(start("reproduce")).toMatchObject({ code: 1, out: "", err: "benny-reproduce is already running: session abc\n" });
  expect(start("triage", "--once")).toMatchObject({ code: 0, out: "started" });
  list(() => [{ ...running, cwd: "/elsewhere" }]);
  expect(start("reproduce")).toMatchObject({ code: 0, out: "started" });
  list((folder) => [{ ...running, pid: undefined, cwd: folder }]);
  expect(start("reproduce")).toMatchObject({ code: 0, out: "started" });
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
  expect(start("triage").err).toBe(`benny-triage is already running: process ${killed.pid}\n`);
  killed.kill("SIGKILL");
  await killed.exited;
  expect(start("triage", "--once").out).toBe("started");
  // A process id that now belongs to someone else is not the old holder.
  const [lock] = [...new Bun.Glob("triage.lock.*").scanSync(state)];
  writeFileSync(join(state, lock), `${process.pid} Thu Jan  1 00:00:00 1970\n`);
  expect(start("triage", "--once").out).toBe("started");
  expect([...new Bun.Glob("triage.*").scanSync(state)]).toHaveLength(1);
}, 30_000);

test("start says so when ps can't tell when a process began", () => {
  const { root, state, start } = starter();
  mkdirSync(state);
  writeFileSync(join(state, "triage.lock.1"), "999999999 \n");
  writeFileSync(join(root, "bin/ps"), "#!/bin/sh\necho 'ps: bad -o argument' >&2\nexit 1\n", { mode: 0o755 });
  expect(start("triage", "--once")).toMatchObject({ code: 1, err: expect.stringContaining("needs a ps") });
  expect([...new Bun.Glob("triage.starting.*").scanSync(state)]).toEqual([]);
});

test("reproduce is off until the operator says where it runs, and triage isn't", () => {
  for (const runsIn of [null, "", "sandbox", "Container", "container vm", "*"]) {
    const { root, artifacts, state, start } = starter([], `echo started; touch "$0.called"`, runsIn);
    const files = () => [...new Bun.Glob("**").scanSync({ cwd: root, dot: true, onlyFiles: false })].sort();
    const before = files();
    for (const form of [["reproduce"], ["reproduce", "--once"]]) {
      const { code, out, err } = start(...form);
      expect({ code, out }).toEqual({ code: 1, out: "" });
      expect(err).toContain(`reproduce_runs_in in ${join(root, "start")} is "${runsIn ?? ""}"`);
      expect(err).toContain('"before you turn on reproduce" in ');
    }
    expect(files()).toEqual(before);
    expect([state, artifacts].some((path) => existsSync(path))).toBe(false);
    expect(start("triage")).toMatchObject({ code: 0, out: "started" });
    expect(start("triage", "--once")).toMatchObject({ code: 0, out: "started" });
  }
  for (const runsIn of ["container", "vm", "separate-user"]) {
    const { start } = starter([], "echo started", runsIn);
    expect(start("reproduce")).toMatchObject({ code: 0, out: "started" });
    expect(start("reproduce", "--once")).toMatchObject({ code: 0, out: "started" });
  }
  expect(readFileSync(join(import.meta.dir, "../README.md"), "utf8")).toContain("\n## before you turn on reproduce\n");
});

test("start says so when bun is missing, in both roles", () => {
  const { root, state } = starter();
  const path = join(root, "no-bun");
  mkdirSync(path);
  symlinkSync(Bun.which("bash")!, join(path, "bash"));
  for (const form of [["triage"], ["triage", "--once"], ["reproduce"], ["reproduce", "--once"]]) {
    const result = Bun.spawnSync([join(root, "start"), ...form], { env: { PATH: path } });
    expect({ code: result.exitCode, err: result.stderr.toString() }).toEqual({ code: 1, err: `benny needs bun, and there is none on this PATH: ${path}\n` });
  }
  expect(existsSync(state)).toBe(false);
});

test("start refuses reproduce settings that leave .git writable", () => {
  const { settings, start } = starter();
  for (const text of ['{"sandbox":{"filesystem":{"allowWrite":[]}}}', '{"sandbox":{"filesystem":{"denyWrite":["/elsewhere/.git"]}}}', "not json"]) {
    writeFileSync(settings, text);
    expect(start("reproduce", "--once")).toMatchObject({ code: 1, out: "", err: expect.stringContaining("sandbox.filesystem.denyWrite") });
  }
  expect(start("triage", "--once").out).toBe("started");
});

test("start makes a private artifact folder and refuses one it doesn't own", () => {
  const made = starter();
  expect(made.start("reproduce").code).toBe(0);
  expect(statSync(made.artifacts).mode & 0o777).toBe(0o700);
  const linked = starter();
  symlinkSync(linked.root, linked.artifacts);
  expect(linked.start("reproduce")).toMatchObject({ code: 1, out: "" });
});
