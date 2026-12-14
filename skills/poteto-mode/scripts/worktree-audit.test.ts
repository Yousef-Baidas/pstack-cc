import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// WORKTREE_AUDIT runs the same tests against another copy of the script.
const SCRIPT = process.env["WORKTREE_AUDIT"] ?? join(import.meta.dir, "worktree-audit.sh");
const UNKNOWN = "unknown, check by hand";
const ODD = 'a\\b"c';

let root: string;
let repo: string;
let bin: string;
let projects: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "worktree-audit-")));
  repo = join(root, "repo");
  bin = join(root, "bin");
  projects = join(root, "claude", "projects");
  mkdirSync(repo);
  mkdirSync(bin);
  mkdirSync(projects, { recursive: true });
  fakeTool("gh", "echo '[]'");
  git(repo, "init", "-q", "-b", "main");
  git(repo, "commit", "-q", "--allow-empty", "-m", "first");
  // gh is only asked in a repo with a remote.
  git(repo, "remote", "add", "origin", join(root, "missing.git"));
});

afterEach(() => {
  spawnSync("chmod", ["-R", "u+rwx", root]);
  rmSync(root, { recursive: true, force: true });
});

function environment(path = bin + ":" + process.env["PATH"]): Record<string, string> {
  return {
    PATH: path,
    // bun test reads dates as UTC unless TZ is set, so the script has to as well.
    TZ: process.env["TZ"] || "UTC",
    HOME: root,
    CLAUDE_CONFIG_DIR: join(root, "claude"),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.com",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.com",
    LC_ALL: "C.UTF-8",
  };
}

function git(cwd: string, ...args: string[]): void {
  const run = spawnSync("git", args, { cwd, env: environment(), encoding: "utf8" });
  if (run.status !== 0) throw new Error("git " + args.join(" ") + ": " + run.stderr);
}

function fakeTool(name: string, body: string): void {
  writeFileSync(join(bin, name), "#!/bin/sh\n" + body + "\n");
  chmodSync(join(bin, name), 0o755);
}

// A PATH holding every tool the script calls except one.
function pathWithout(missing: string): string {
  const only = join(root, "only");
  mkdirSync(only);
  const tools = ["bash", "cut", "date", "du", "env", "find", "git", "grep", "head", "jq", "mktemp", "rg", "rm", "sed", "sort", "stat", "touch", "xargs"];
  for (const tool of tools.filter((name) => name !== missing)) {
    const found = Bun.which(tool);
    if (found === null) throw new Error("the tests need " + tool);
    symlinkSync(found, join(only, tool));
  }
  if (missing !== "gh") symlinkSync(join(bin, "gh"), join(only, "gh"));
  return only;
}

/** A worktree whose branch is already merged into main. */
function addWorktree(name: string, branch = "topic"): string {
  const path = join(root, name);
  git(repo, "worktree", "add", "-q", "-b", branch, path);
  return path;
}

function folderOf(cwd: string): string {
  return join(projects, cwd.replace(/[^A-Za-z0-9]/g, "-"));
}

function writeChat(folder: string, text: string, ageDays: number, name = "chat.jsonl"): string {
  const path = join(folder, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  const when = new Date(Date.now() - ageDays * 86_400_000);
  utimesSync(path, when, when);
  return path;
}

function line(cwd: string): string {
  return JSON.stringify({ type: "user", cwd }) + "\n";
}

function command(text: string): string {
  return JSON.stringify({ type: "assistant", input: { command: text } }) + "\n";
}

function day(ageDays: number): string {
  const when = new Date(Date.now() - ageDays * 86_400_000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return when.getFullYear() + "-" + pad(when.getMonth() + 1) + "-" + pad(when.getDate());
}

type Row = { merged: string; dirty: string; pr: string; lastChat: string; bucket: string; worktree: string };

function audit(env = environment(), from = repo): { status: number | null; stderr: string; rows: Row[] } {
  const run = spawnSync(SCRIPT, ["-b", "main", from], { env, encoding: "utf8" });
  const rows = run.stdout.split("\n").slice(2).filter(Boolean).map((text) => {
    const [, , merged = "", dirty = "", , pr = "", lastChat = "", bucket = "", worktree = "", ...rest] = text.split("\t");
    if (rest.length > 0) throw new Error("too many columns: " + text);
    return { merged, dirty, pr, lastChat, bucket, worktree };
  });
  return { status: run.status, stderr: run.stderr, rows };
}

function bucket(env?: Record<string, string>): string | undefined {
  const { rows } = audit(env);
  expect(rows).toHaveLength(1);
  return rows[0]?.bucket;
}

describe("a path with a backslash and a double quote", () => {
  it("finds a recent chat", () => {
    const worktree = addWorktree(ODD);
    writeChat(folderOf(worktree), line(worktree), 0);
    expect(audit().rows).toMatchObject([{ bucket: "verify-recent-chat", lastChat: day(0), worktree }]);
  });

  it("is safe with the date of an old chat", () => {
    const worktree = addWorktree(ODD);
    writeChat(folderOf(repo), line(repo) + line(worktree + "/src"), 30);
    expect(audit().rows).toMatchObject([{ bucket: "safe", merged: "YES", lastChat: day(30), worktree }]);
  });
});

describe("readable input", () => {
  it("keeps a merged worktree with an old chat safe", () => {
    const worktree = addWorktree("plain");
    writeChat(folderOf(worktree), line(worktree), 30);
    const { rows, stderr } = audit();
    expect(rows).toMatchObject([{ bucket: "safe", dirty: "clean", pr: "-", lastChat: day(30), worktree }]);
    expect(stderr).toBe("");
  });

  it("is safe when no chat was started there", () => {
    addWorktree("plain");
    expect(audit().rows).toMatchObject([{ bucket: "safe", lastChat: "-" }]);
  });

  it("reads a path with a space", () => {
    const worktree = addWorktree("two words");
    writeChat(folderOf(worktree), line(worktree), 0);
    expect(audit().rows).toMatchObject([{ bucket: "verify-recent-chat", worktree }]);
  });

  it("finds the folder of a path with an emoji", () => {
    const worktree = addWorktree("café-🚀");
    writeChat(folderOf(worktree), line(worktree), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it.each(["-r37", ".old", "_b", "2", "--x"])("does not match glint-482%s for glint-482", (rest) => {
    const worktree = addWorktree("glint-482");
    writeChat(folderOf(repo), line(worktree + rest) + command("cd " + worktree + rest + " && make"), 0);
    expect(audit().rows).toMatchObject([{ bucket: "safe", lastChat: "-" }]);
  });

  it.each([" && make", "; make", "\nmake", "", "'", ")", ". Then", "é"])("finds a path followed by %j", (rest) => {
    const worktree = addWorktree("glint-482");
    writeChat(folderOf(repo), line(repo) + command("cd " + worktree + rest), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it.each([
    ["two words", "two\\ words"],
    ["a(b)&c", "a\\(b\\)\\&c"],
    [ODD, 'a\\\\b\\"c'],
  ])("finds %j escaped for the shell", (name, escaped) => {
    const worktree = addWorktree(name);
    writeChat(folderOf(repo), line(repo) + command("cd " + join(root, escaped) + " && make"), 0);
    expect(audit().rows).toMatchObject([{ bucket: "verify-recent-chat", worktree }]);
  });

  it("takes every character of a path literally", () => {
    const worktree = addWorktree("a\\b\"c [d].*+?(e){2}|^$&#~");
    writeChat(folderOf(repo), line(repo) + command("cd '" + worktree + "' && make"), 0);
    expect(audit().rows).toMatchObject([{ bucket: "verify-recent-chat", worktree }]);
  });

  it("holds uncommitted work and open PRs when a transcript cannot be parsed", () => {
    writeChat(folderOf(repo), "not json\n", 30);
    const worktree = addWorktree("plain");
    fakeTool("gh", `echo '[{"number":8,"state":"MERGED","headRefName":"topic"},{"number":7,"state":"OPEN","headRefName":"topic"}]'`);
    expect(audit().rows).toMatchObject([{ bucket: "hold-open-pr", pr: "#7/open" }]);
    writeFileSync(join(worktree, "file"), "");
    git(worktree, "add", "file");
    expect(bucket()).toBe("hold-wip");
  });

  it("finds the open PR of a branch that shares its name with a tag", () => {
    addWorktree("plain");
    git(repo, "tag", "topic");
    fakeTool("gh", `echo '[{"number":7,"state":"OPEN","headRefName":"topic"}]'`);
    expect(bucket()).toBe("hold-open-pr");
  });
});

describe("a main worktree that git lists as its git folder", () => {
  function chatIn(checkout: string, worktree: string): void {
    writeChat(folderOf(checkout), line(checkout) + command("cd " + worktree + " && make"), 0);
  }

  it("finds the chats of a submodule's checkout", () => {
    const outer = join(root, "outer");
    const checkout = join(outer, "sub");
    const worktree = join(root, "plain");
    git(root, "init", "-q", outer);
    git(outer, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", repo, "sub");
    git(checkout, "worktree", "add", "-q", "-b", "topic", worktree);
    chatIn(checkout, worktree);
    expect(audit(environment(), checkout).rows).toMatchObject([{ bucket: "verify-recent-chat", worktree }]);
    expect(audit(environment(), worktree).rows).toMatchObject([{ bucket: "verify-recent-chat", worktree }]);
  });

  it("finds the chats of a --separate-git-dir checkout only from inside it", () => {
    const checkout = join(root, "checkout");
    const worktree = join(root, "plain");
    git(root, "init", "-q", "-b", "main", "--separate-git-dir", join(root, "store"), checkout);
    git(checkout, "commit", "-q", "--allow-empty", "-m", "first");
    git(checkout, "worktree", "add", "-q", "-b", "topic", worktree);
    chatIn(checkout, worktree);
    expect(audit(environment(), checkout).rows).toMatchObject([{ bucket: "verify-recent-chat", worktree }]);
    const { rows, stderr } = audit(environment(), worktree);
    expect(rows).toMatchObject([{ bucket: UNKNOWN, worktree }]);
    expect(stderr).toContain("main checkout");
  });

  it("needs no checkout for a bare repo", () => {
    const bare = join(root, "bare.git");
    const worktree = join(root, "plain");
    git(root, "clone", "-q", "--bare", repo, bare);
    git(bare, "worktree", "add", "-q", "-b", "topic", worktree);
    for (const from of [bare, worktree]) {
      const { rows, stderr } = audit(environment(), from);
      expect(rows).toMatchObject([{ bucket: "safe", worktree }]);
      expect(stderr).toBe("");
    }
  });
});

describe("a path written from the home folder", () => {
  it.each([
    ["~/", "~/wt/glint-482"],
    ["$HOME/", "$HOME/wt/glint-482"],
    ["${HOME}/", "${HOME}/wt/glint-482"],
    ["a quoted $HOME", '"$HOME"/wt/glint-482'],
    ["double quotes", '"$HOME/wt/glint-482"'],
    ["a subfolder", "~/wt/glint-482/src"],
    ["the end of a sentence", "~/wt/glint-482."],
    ["a tab before it", "\t~/wt/glint-482"],
  ])("finds %s", (_, written) => {
    addWorktree("wt/glint-482");
    writeChat(folderOf(repo), line(repo) + command("cd " + written), 0);
    expect(bucket()).toBe("verify-recent-chat");
    writeChat(folderOf(repo), line(repo) + command(written), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it.each(["two words", "two\\ words"])("finds %j", (written) => {
    addWorktree("wt/two words");
    writeChat(folderOf(repo), line(repo) + command("cd ~/wt/" + written + " && make"), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it("finds a path with a backslash and a double quote", () => {
    addWorktree("wt/" + ODD);
    writeChat(folderOf(repo), line(repo) + command("cd ~/wt/" + ODD + " && make"), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it.each(["~/wt/glint-482-r37", "~/wt/glint-4821", "~/wt/glint-482.old", "~/glint-482", "$HOMER/wt/glint-482"])(
    "does not match %s",
    (written) => {
      addWorktree("wt/glint-482");
      writeChat(folderOf(repo), line(repo) + command("cd " + written + " && make"), 0);
      expect(audit().rows).toMatchObject([{ bucket: "safe", lastChat: "-" }]);
    },
  );

  it.each(["~", "$HOME", "link"])("finds %s when HOME is a link", (start) => {
    const link = join(root, "link");
    mkdirSync(join(root, "real"));
    symlinkSync(join(root, "real"), link);
    addWorktree("real/plain");
    writeChat(folderOf(repo), line(repo) + command("cd " + (start === "link" ? link : start) + "/plain && make"), 0);
    expect(bucket({ ...environment(), HOME: link })).toBe("verify-recent-chat");
  });

  it("finds ~/ when HOME ends with a slash", () => {
    addWorktree("plain");
    writeChat(folderOf(repo), line(repo) + command("cd ~/plain && make"), 0);
    expect(bucket({ ...environment(), HOME: root + "/" })).toBe("verify-recent-chat");
  });

  it.each(["/elsewhere", "", undefined])("still reads full paths when HOME is %j", (home) => {
    const worktree = addWorktree("plain");
    const { HOME: _, ...rest } = environment();
    const env = home === undefined ? rest : { ...rest, HOME: home };
    const chat = line(repo) + command("cd ~/plain && make");
    writeChat(folderOf(repo), chat, 0);
    expect(audit(env)).toMatchObject({ status: 0, rows: [{ bucket: "safe", lastChat: "-" }] });
    writeChat(folderOf(repo), chat + command("cd " + worktree), 0);
    expect(bucket(env)).toBe("verify-recent-chat");
  });
});

describe("a path quoted in pieces", () => {
  // START is each way to name the folder that holds wt/.
  const starts = ["~", "~me", "$HOME", "${HOME}", '"$HOME"', '"${HOME}"', "/full"];
  const spellings: [name: string, written: string][] = [
    ["two words", 'START/"wt/two words"'],
    ["two words", 'START/wt/"two words"'],
    ["two words", "START/wt/'two words'"],
    ["two words", 'START/wt/two" "words'],
    ["two words", "START/wt/two' words'"],
    ["a", "START'/wt/a'"],
    ["a", 'START"/wt"/a'],
    ["a", 'START/"wt"/"a"/src'],
    ["a", "START//wt/a"],
    ["a", "START/wt//a"],
    ["a", "START/./wt/././a"],
    ["a", 'START/".//wt"/./a'],
    ["a", "START\\/wt\\/a"],
    ["a", "START/\\wt/\\a"],
  ];
  const cases = starts.flatMap((start) =>
    spellings.map(([name, written]): [string, string] => [name, written.split("START").join(start)]),
  );
  const whole: [string, string][] = [
    ["a", '"$HOME/"wt/a'],
    ["a", '"${HOME}/"wt/a'],
    ["a", '"${HOME}/wt"/a'],
    ["a", "'/full/'wt/a"],
    ["a", '"/full/wt"/a'],
  ];
  const full = (written: string) => written.split("/full").join(root);

  it.each([...cases, ...whole])("finds %j written as %s", (name, written) => {
    addWorktree("wt/" + name);
    writeChat(folderOf(repo), line(repo) + command("cd " + full(written) + " && make"), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it.each(starts)("finds %s in JSON inside a JSON string, once and twice", (start) => {
    addWorktree("wt/two words");
    const text = command("cd " + full(start) + '/wt/"two words" && make');
    for (const nested of [command(text), command(command(text))]) {
      writeChat(folderOf(repo), line(repo) + nested, 0);
      expect(bucket()).toBe("verify-recent-chat");
    }
  });

  it.each([
    ["a", 'START/wt/"ab"'],
    ["a", "START/wt//ab"],
    ["a", 'START/"wt/a-r37"'],
    ["a", "START/wt/b/a"],
    ["a", "START/wt/.a"],
    ["a", "START/wt/../a"],
    ["an", "START/wt/a\n"],
    ["at", "START/wt/a\t"],
    ["anext", "START/wt/a\next"],
    ["next", "START/wt/\next"],
    ["two words", 'START/wt/"two  words"'],
  ])("does not match %j in %j", (name, written) => {
    addWorktree("wt/" + name);
    for (const start of starts) {
      writeChat(folderOf(repo), line(repo) + command("cd " + full(written.split("START").join(start))), 0);
      expect(audit().rows).toMatchObject([{ bucket: "safe", lastChat: "-" }]);
    }
  });

  it.each(["\nmake", "\tmake", "\\\nmake"])("finds a path followed by %j", (rest) => {
    addWorktree("wt/a");
    for (const start of starts) {
      writeChat(folderOf(repo), line(repo) + command("cd " + full(start) + '/"wt"/a' + rest), 0);
      expect(bucket()).toBe("verify-recent-chat");
    }
  });
});

describe("a git operation in progress", () => {
  // Where it can, a case leaves HEAD merged into main and the files clean, so
  // that only the operation keeps the worktree from being safe.
  function commit(cwd: string, file: string, text: string): void {
    writeFileSync(join(cwd, file), text);
    git(cwd, "add", file);
    git(cwd, "commit", "-q", "-m", file + " " + text);
  }

  // Runs a git command that stops halfway.
  function stop(cwd: string, args: string[], env = {}): void {
    const run = spawnSync("git", args, { cwd, env: { ...environment(), ...env }, encoding: "utf8" });
    if (run.error) throw run.error;
  }

  function expectUnknown(worktree: string, operation: string): Row | undefined {
    const { rows, stderr } = audit();
    expect(rows).toMatchObject([{ bucket: UNKNOWN, worktree }]);
    expect(stderr).toContain(worktree + " has a " + operation + " in progress");
    return rows[0];
  }

  function pausedRebase(): string {
    const worktree = addWorktree("plain");
    commit(worktree, "topic", "1");
    commit(repo, "main", "1");
    stop(worktree, ["rebase", "-i", "main"], { GIT_SEQUENCE_EDITOR: "sed -i.bak '1s/^/break\\n/'" });
    return worktree;
  }

  it("is unknown for a paused rebase", () => {
    expect(expectUnknown(pausedRebase(), "rebase")).toMatchObject({ dirty: "clean", merged: "YES" });
  });

  it("shows the open PR of the branch being rebased", () => {
    const worktree = pausedRebase();
    fakeTool("gh", `echo '[{"number":7,"state":"OPEN","headRefName":"topic"}]'`);
    expect(expectUnknown(worktree, "rebase")).toMatchObject({ pr: "#7/open" });
  });

  it("is unknown for a paused rebase of a detached HEAD", () => {
    const worktree = addWorktree("plain");
    git(worktree, "checkout", "-q", "--detach");
    stop(worktree, ["rebase", "--force-rebase", "-x", "false", "--root"]);
    expect(expectUnknown(worktree, "rebase")).toMatchObject({ pr: "-" });
  });

  it.each(["--merge", "--apply"])("is unknown for a rebase %s with a conflict", (backend) => {
    const worktree = addWorktree("plain");
    commit(worktree, "file", "topic");
    commit(repo, "file", "main");
    stop(worktree, ["rebase", backend, "main"]);
    expect(expectUnknown(worktree, "rebase")?.dirty).toStartWith("wip:");
  });

  it("is unknown for a merge, with or without a conflict", () => {
    const worktree = addWorktree("plain");
    git(repo, "checkout", "-q", "-b", "other");
    commit(repo, "file", "other");
    git(repo, "checkout", "-q", "main");
    git(worktree, "merge", "-q", "--no-ff", "--no-commit", "-s", "ours", "other");
    expect(expectUnknown(worktree, "merge")).toMatchObject({ dirty: "clean", merged: "YES" });
    git(worktree, "merge", "--abort");
    expect(bucket()).toBe("safe");
    commit(worktree, "file", "topic");
    stop(worktree, ["merge", "other"]);
    expectUnknown(worktree, "merge");
  });

  it("is unknown for git am", () => {
    const worktree = addWorktree("plain");
    commit(repo, "file", "1");
    commit(repo, "file", "2");
    git(repo, "format-patch", "-q", "-1", "-o", root);
    stop(worktree, ["am", join(root, "0001-file-2.patch")]);
    expect(expectUnknown(worktree, "git am")).toMatchObject({ dirty: "clean", merged: "YES" });
  });

  it.each(["cherry-pick", "revert"])("is unknown for a %s", (operation) => {
    commit(repo, "file", "1");
    commit(repo, "file", "2");
    commit(repo, "file", "3");
    const worktree = addWorktree("plain");
    // Both stop on a conflict. Resolving it to what HEAD has leaves clean files.
    stop(worktree, [operation, "main~1"]);
    git(worktree, "checkout", "-q", "HEAD", "--", "file");
    expect(expectUnknown(worktree, operation)).toMatchObject({ dirty: "clean", merged: "YES" });
  });

  it("is unknown between two picks", () => {
    commit(repo, "file", "1");
    commit(repo, "file", "2");
    commit(repo, "file", "3");
    const worktree = addWorktree("plain");
    stop(worktree, ["cherry-pick", "main~1", "main~2"]);
    git(worktree, "checkout", "-q", "HEAD", "--", "file");
    git(worktree, "update-ref", "-d", "CHERRY_PICK_HEAD");
    expect(expectUnknown(worktree, "cherry-pick or revert")).toMatchObject({ dirty: "clean", merged: "YES" });
  });

  it("is unknown for a bisect, and shows the open PR of its branch", () => {
    for (const text of ["1", "2", "3", "4"]) commit(repo, "file", text);
    const worktree = addWorktree("plain");
    git(worktree, "bisect", "start", "HEAD", "HEAD~3");
    expect(expectUnknown(worktree, "bisect")).toMatchObject({ dirty: "clean", merged: "YES", pr: "-" });
    fakeTool("gh", `echo '[{"number":7,"state":"OPEN","headRefName":"topic"}]'`);
    expect(expectUnknown(worktree, "bisect")).toMatchObject({ pr: "#7/open" });
    git(worktree, "bisect", "reset");
    fakeTool("gh", "echo '[]'");
    expect(bucket()).toBe("safe");
  });

  it("does not blame another worktree", () => {
    const busy = pausedRebase();
    const free = addWorktree("free", "free");
    const buckets = new Map(audit().rows.map((row) => [row.worktree, row.bucket]));
    expect(buckets).toEqual(new Map([[busy, UNKNOWN], [free, "safe"]]));
  });

  it("is unknown when git cannot name its folder", () => {
    addWorktree("plain");
    fakeTool("git", 'case "$*" in "-C "*--absolute-git-dir*) exit 128 ;; esac\nexec ' + Bun.which("git") + ' "$@"');
    expect(bucket()).toBe(UNKNOWN);
  });
});

describe("open PRs from any author", () => {
  // Answers the list of the operator's own PRs and the list for one branch.
  function fakeGh(own: string, branch: string): void {
    fakeTool("gh", 'case "$*" in\n*"--author @me"*) ' + own + ' ;;\n*"--head topic "*"--state open"*) ' + branch + " ;;\n*) exit 1 ;;\nesac");
  }
  const prs = (...list: object[]) => "echo '" + JSON.stringify(list) + "'";

  it("holds a worktree whose branch has someone else's open PR", () => {
    addWorktree("plain");
    fakeGh(prs({ number: 8, state: "MERGED", headRefName: "topic" }), prs({ number: 7, state: "OPEN", headRefName: "topic" }));
    expect(audit().rows).toMatchObject([{ bucket: "hold-open-pr", pr: "#7/open" }]);
  });

  it("keeps the state of your closed PR when no open one exists", () => {
    addWorktree("plain");
    fakeGh(prs({ number: 8, state: "MERGED", headRefName: "topic" }), prs());
    expect(audit().rows).toMatchObject([{ bucket: "safe", pr: "#8/merged" }]);
  });

  it("is unknown when only the lookup by branch fails", () => {
    addWorktree("plain");
    fakeGh(prs({ number: 8, state: "MERGED", headRefName: "topic" }), "exit 1");
    const { rows, stderr } = audit();
    expect(rows).toMatchObject([{ bucket: UNKNOWN, pr: "?" }]);
    expect(stderr).toContain("could not read PRs");
  });

  it("is unknown when the lookup by branch is cut", () => {
    addWorktree("plain");
    const other = Array.from({ length: 100 }, (_, number) => ({ number, state: "OPEN", headRefName: "other" }));
    fakeGh(prs(), prs(...other));
    const { rows, stderr } = audit();
    expect(rows).toMatchObject([{ bucket: UNKNOWN, pr: "?" }]);
    expect(stderr).toContain("gh returned 100 PRs");
  });
});

describe("a locked worktree", () => {
  it.each([[], ["--reason", "agent\nrunning"]])("is unknown, with a warning", (...reason) => {
    const free = addWorktree("free", "free");
    const worktree = addWorktree("plain");
    git(repo, "worktree", "lock", ...reason, worktree);
    const { rows, stderr } = audit();
    const buckets = new Map(rows.map((row) => [row.worktree, row.bucket]));
    expect(buckets).toEqual(new Map([[worktree, UNKNOWN], [free, "safe"]]));
    expect(stderr).toContain(worktree + " is locked");
  });

  it("still reports a recent chat", () => {
    const worktree = addWorktree("plain");
    git(repo, "worktree", "lock", worktree);
    writeChat(folderOf(worktree), line(worktree), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });
});

it("does not write to a worktree's index", () => {
  writeFileSync(join(repo, "file"), "");
  git(repo, "add", "file");
  git(repo, "commit", "-q", "-m", "file");
  const worktree = addWorktree("plain");
  utimesSync(join(worktree, "file"), 1, 1);
  const index = join(repo, ".git/worktrees/plain/index");
  const before = readFileSync(index);
  expect(bucket()).toBe("safe");
  expect(readFileSync(index).equals(before)).toBe(true);
});

describe("a chat that ran this script", () => {
  function ownOutput(): string {
    const run = spawnSync(SCRIPT, ["-b", "main", repo], { env: environment(), encoding: "utf8" });
    return JSON.stringify({ type: "user", cwd: repo, output: run.stdout }) + "\n";
  }

  it("is not a chat in the worktrees it lists", () => {
    const worktree = addWorktree("plain");
    const output = ownOutput();
    expect(output).toContain("\\t" + worktree + "\\n");
    writeChat(folderOf(repo), output, 0);
    expect(audit().rows).toMatchObject([{ bucket: "safe", lastChat: "-" }]);
  });

  it("counts for the worktree it also used", () => {
    const used = addWorktree("used", "used");
    const listed = addWorktree("listed", "listed");
    writeChat(folderOf(repo), ownOutput() + command("cd " + used + " && make"), 0);
    const buckets = new Map(audit().rows.map((row) => [row.worktree, row.bucket]));
    expect(buckets).toEqual(new Map([[used, "verify-recent-chat"], [listed, "safe"]]));
  });

  it.each(["t", "\\t", "\\\\t", "\n", "\t "])("counts a path after %j", (before) => {
    const worktree = addWorktree("plain");
    writeChat(folderOf(repo), line(repo) + command(before + worktree), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it.each(["\t", "\\\t"])("does not count a path after %j", (before) => {
    const worktree = addWorktree("plain");
    writeChat(folderOf(repo), line(repo) + command(before + worktree), 0);
    expect(bucket()).toBe("safe");
  });
});

describe("chats started in a subfolder", () => {
  it("finds one below the worktree", () => {
    const cwd = join(addWorktree("plain"), "packages/app");
    writeChat(folderOf(cwd), line(cwd), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it("finds one below the main worktree", () => {
    const worktree = addWorktree("plain");
    const cwd = join(repo, "packages/app");
    writeChat(folderOf(cwd), line(cwd) + command("cd " + worktree + " && make"), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it("finds one in a folder shared with another project", () => {
    const worktree = addWorktree("plain");
    writeChat(folderOf(worktree + "-web"), line(worktree + "-web"), 30, "a.jsonl");
    writeChat(folderOf(worktree + "-web"), line(worktree + "/web"), 0, "b.jsonl");
    writeChat(folderOf(worktree + "-web"), line(worktree + "-web"), 30, "c.jsonl");
    expect(bucket()).toBe("verify-recent-chat");
  });

  it("skips another project's folder and one without transcripts", () => {
    const worktree = addWorktree("plain");
    writeChat(folderOf(worktree + "-web"), line(worktree + "-web") + command("ls " + worktree), 0);
    mkdirSync(join(folderOf(worktree + "-old"), "memory"), { recursive: true });
    expect(audit().rows).toMatchObject([{ bucket: "safe", lastChat: "-" }]);
  });

  it("is unknown when a transcript does not say where it ran", () => {
    const worktree = addWorktree("plain");
    writeChat(folderOf(worktree + "-web"), line(worktree + "-web"), 30, "a.jsonl");
    writeChat(folderOf(worktree + "-web"), "not json\n", 30, "b.jsonl");
    expect(bucket()).toBe(UNKNOWN);
  });
});

describe("transcripts that cannot be read", () => {
  const broken: [string, string][] = [
    ["plain text", "not json\n"],
    ["a line cut in the middle", line("/x") + '{"cwd":"/x'],
    ["a line that is not an object", '"text"\n'],
    ["an empty file", ""],
  ];
  it.each(broken)("is unknown for %s", (_, text) => {
    const worktree = addWorktree("plain");
    const chat = writeChat(folderOf(worktree), text, 30, "session/subagents/agent-1.jsonl");
    const { rows, stderr } = audit();
    expect(rows).toMatchObject([{ bucket: UNKNOWN }]);
    expect(stderr).toContain(chat);
  });

  it("still reports a recent chat in a broken transcript", () => {
    const worktree = addWorktree("plain");
    writeChat(folderOf(worktree), line(worktree) + "{", 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it("is unknown for every worktree, with one warning, when the main folder has a broken one", () => {
    addWorktree("one", "one");
    addWorktree("two", "two");
    const chat = writeChat(folderOf(repo), "not json\n", 30);
    const { rows, stderr } = audit();
    expect(rows.map((row) => row.bucket)).toEqual([UNKNOWN, UNKNOWN]);
    expect(stderr.split(chat)).toHaveLength(2);
  });

  it("is unknown for a broken link", () => {
    const folder = folderOf(addWorktree("plain"));
    mkdirSync(folder);
    symlinkSync(join(root, "gone"), join(folder, "chat.jsonl"));
    expect(bucket()).toBe(UNKNOWN);
  });

  it("is unknown without a projects folder", () => {
    addWorktree("plain");
    rmSync(projects, { recursive: true });
    expect(bucket()).toBe(UNKNOWN);
  });

  it.skipIf(process.getuid?.() === 0)("is unknown without permission", () => {
    const worktree = addWorktree("plain");
    const chat = writeChat(folderOf(worktree), line(worktree), 30);
    for (const path of [chat, folderOf(worktree), projects]) {
      chmodSync(path, 0o000);
      expect(bucket()).toBe(UNKNOWN);
      chmodSync(path, 0o755);
    }
    expect(bucket()).toBe("safe");
  });
});

describe("a path too long for its folder name", () => {
  const long = "long-" + "x".repeat(210);
  const folder = (path: string) => folderOf(path).slice(0, projects.length + 1 + 200) + "-hash";

  it("uses a folder whose sessions ran in the worktree", () => {
    const worktree = addWorktree(long);
    writeChat(folder(worktree), line(worktree + "/src"), 0);
    expect(bucket()).toBe("verify-recent-chat");
  });

  it("skips another project's folder, whatever a nested cwd says", () => {
    const worktree = addWorktree(long);
    writeChat(folder(worktree), JSON.stringify({ input: { cwd: worktree } }) + "\n" + line("/other"), 0);
    expect(audit().rows).toMatchObject([{ bucket: "safe", lastChat: "-" }]);
  });

  it("is unknown when no transcript says where it ran", () => {
    const worktree = addWorktree(long);
    writeChat(folder(worktree), '{"type":"summary"}\n', 30);
    expect(bucket()).toBe(UNKNOWN);
  });
});

describe("missing or failing tools", () => {
  it.each(["rg", "jq", "gh"])("is unknown without %s", (tool) => {
    const worktree = addWorktree("plain");
    writeChat(folderOf(worktree), line(worktree), 30);
    expect(bucket(environment(pathWithout(tool)))).toBe(UNKNOWN);
  });

  it.each(["rg", "gh", "stat"])("is unknown when %s fails", (tool) => {
    const worktree = addWorktree("plain");
    writeChat(folderOf(worktree), line(worktree), 30);
    fakeTool(tool, "exit 2");
    expect(bucket()).toBe(UNKNOWN);
  });

  it.each(["{}", "[] []", "null"])("is unknown when gh prints %s", (output) => {
    addWorktree("plain");
    fakeTool("gh", "echo '" + output + "'");
    expect(bucket()).toBe(UNKNOWN);
  });

  it("is unknown when gh cuts its list", () => {
    addWorktree("plain");
    const prs = Array.from({ length: 1000 }, (_, number) => ({ number, state: "MERGED", headRefName: "other" }));
    writeFileSync(join(root, "prs.json"), JSON.stringify(prs));
    fakeTool("gh", "cat '" + join(root, "prs.json") + "'");
    expect(bucket()).toBe(UNKNOWN);
  });

  it.each(["status", "rev-parse --verify --quiet HEAD", "merge-base"])("is unknown when git %s fails in the worktree", (command) => {
    addWorktree("plain");
    fakeTool("git", 'case "$*" in *"' + command + '"*) exit 128 ;; esac\nexec ' + Bun.which("git") + ' "$@"');
    expect(bucket()).toBe(UNKNOWN);
  });

  it("stops when git has no worktree list -z", () => {
    addWorktree("plain");
    fakeTool("git", 'case "$*" in "worktree list"*-z*) exit 129 ;; esac\nexec ' + Bun.which("git") + ' "$@"');
    const { status, stderr, rows } = audit();
    expect(status).toBe(1);
    expect(stderr).toContain("2.36");
    expect(rows).toEqual([]);
  });
});

describe("worktrees git cannot read", () => {
  it("reads each worktree when GIT_DIR is exported", () => {
    writeFileSync(join(addWorktree("plain"), "file"), "");
    git(join(root, "plain"), "add", "file");
    expect(bucket({ ...environment(), GIT_DIR: join(repo, ".git") })).toBe("hold-wip");
  });

  it("is unknown when the folder is gone", () => {
    rmSync(addWorktree("plain"), { recursive: true });
    expect(bucket()).toBe(UNKNOWN);
  });

  it("is unknown inside the main worktree without its .git file", () => {
    const worktree = addWorktree("repo/.claude/worktrees/plain");
    rmSync(join(worktree, ".git"));
    expect(audit().rows).toMatchObject([{ bucket: UNKNOWN, dirty: "?" }]);
  });
});

it.each([
  ["a tab", "a\tb", "a\\tb"],
  ["a newline", "a\nb", "a\\nb"],
])("escapes a path with %s and marks it unknown", (_, name, shown) => {
  addWorktree(name);
  const { rows } = audit();
  expect(rows).toMatchObject([{ bucket: UNKNOWN }]);
  expect(rows[0]?.worktree).toContain(shown);
});

it("is unknown for a path with combining marks", () => {
  addWorktree("cafe\u{301}");
  expect(bucket()).toBe(UNKNOWN);
});
