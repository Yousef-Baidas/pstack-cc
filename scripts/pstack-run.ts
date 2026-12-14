import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { COPYFILE_EXCL } from "node:constants";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { clearCheck, setCheck, showCheck, stateRoot, stopHook } from "./pstack-run-done-check.ts";

const HELP = `pstack-run: start, watch and continue the background sessions of an unattended run

pstack-run start --name <n> --branch <b> --base <sha or ref> --prompt-file <f>
                 [--role owner|verifier] [--model <m>] [--effort <e>]
                 [--permission-mode <m>] [--ports <first>-<last>] [--dir <folder>] [-- <more claude flags>]
    Starts a background session in its own worktree and records it. An owner runs on
    opus medium, a verifier on sonnet medium. Refuses a branch that has a live session,
    a branch another worktree has checked out, and a name already in use.
pstack-run status [--dir <folder>] [--json]
    Every recorded session with its live state. "gone" means it was deleted with claude rm.
pstack-run wait [--dir <folder>] [--timeout <minutes>]
    Returns when a recorded session ends its turn or blocks on a question or permission
    prompt, and names it. Each stop is reported once, also across calls. Returns at once
    when every session has ended and been reported. Exits 124 at the timeout. Run it as a
    background command to be woken. It can miss a second prompt inside a subagent, and a turn
    the operator started that ended between two looks, so check status now and then.
pstack-run continue <branch|id> --prompt-file <f> [--stop] [--dir <folder>]
    Gives the session its next prompt with claude -p --resume and prints the JSON result
    when that turn ends, so run it as a background command. Stops an idle process first.
    Refuses a session that is working or has a prompt open, unless --stop interrupts it.
    Takes model, effort, permission mode and flags from the record, but never bypassPermissions.
pstack-run stop <branch|id> [--dir <folder>]
    Stops the session and keeps its conversation and worktree.

pstack-run done-check set -- <command...>
    Arms the Stop hook for this session: it can't end until the command passes. Runs the
    command once from this folder and prints the result. The command is not a shell line;
    for one, use: -- sh -c '<line>'. It has 540 seconds. The hook runs it in the same subfolder
    of the worktree the session is in by then.
pstack-run done-check clear --reason <text>
pstack-run done-check show

<folder> holds one record file per branch, <branch with / as ->.tsv, and defaults to .audit
in the repository's main checkout, whichever worktree you run from, or in the current folder
outside a repository. start keeps .audit out of git with a .gitignore of *, unless git tracks
files in it. Use --dir only for a folder the operator has already trusted, or Claude Code
refuses to start the session.
A branch name picks the newest session on that branch.`;

const ROOT = dirname(import.meta.dir);
const WORKER = join(ROOT, "skills", "poteto-mode", "worker.md");
const LOG_DIR = join(ROOT, "skills", "show-me-your-work");
const LOG = join(LOG_DIR, "scripts", "log.sh");
const PHASE = "pstack-run";
const ROLE_DEFAULTS = {
  owner: { model: "opus", effort: "medium" },
  verifier: { model: "sonnet", effort: "medium" },
} as const;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
// start has its own option for the mode, and continue repeats these from a file that owners can write.
const REFUSED_FLAG = /^(--|--settings|--permission-mode|--(allow-)?dangerously-skip-permissions)(=|$)/;
// The tests shorten these.
const POLL_MS = Number(process.env["PSTACK_RUN_POLL_MS"] || 5_000);
const LOOKUP_MS = Number(process.env["PSTACK_RUN_LOOKUP_MS"] || 15_000);

type Role = keyof typeof ROLE_DEFAULTS;

interface Session {
  readonly file: string;
  readonly id: string;
  readonly session: string;
  readonly role: Role;
  readonly branch: string;
  readonly name: string;
  readonly worktree: string;
  readonly model: string;
  readonly effort: string;
  readonly permissionMode: string;
  readonly flags: readonly string[];
  readonly last: { readonly ts: string; readonly event: string; readonly result: string };
}

/** One entry of claude agents --json --all. A claude -p run is listed as interactive while it lasts. */
interface Agent {
  readonly id?: string;
  readonly kind: string;
  readonly pid?: number;
  readonly sessionId?: string;
  readonly state?: string;
  readonly status?: string;
  readonly waitingFor?: string;
}

interface View {
  readonly state: string;
  readonly working: boolean;
  readonly blocked: boolean;
  readonly alive: boolean;
  readonly waitingFor: string;
}

class UsageError extends Error {}

function run(command: string[], cwd?: string) {
  const child = Bun.spawnSync(command, { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  return { code: child.exitCode, out: child.stdout.toString(), err: child.stderr.toString() };
}

function must(command: string[], problem: string, cwd?: string): string {
  const result = run(command, cwd);
  if (result.code !== 0) throw new Error(problem + "\n" + (result.err + result.out).trim());
  return result.out.trim();
}

function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 24);
}

function shellQuote(text: string): string {
  return /^[\w@%+=:,./-]+$/.test(text) ? text : "'" + text.replaceAll("'", "'\\''") + "'";
}

// Locks. An exclusive SQLite transaction ends with its process, so a crash leaves nothing to clean up.

function tryLock(key: string, waitMs: number): (() => void) | null {
  const folder = join(stateRoot(), "locks");
  mkdirSync(folder, { recursive: true });
  const db = new Database(join(folder, digest(key) + ".db"));
  try {
    db.exec("PRAGMA busy_timeout = " + waitMs);
    db.exec("BEGIN EXCLUSIVE");
    return () => db.close();
  } catch (error) {
    db.close();
    if ((error as { code?: string }).code === "SQLITE_BUSY") return null;
    throw error;
  }
}

function continueLock(session: Session): string {
  return "continue " + session.id;
}

function isContinuing(session: Session): boolean {
  const release = tryLock(continueLock(session), 0);
  release?.();
  return release === null;
}

// A running continue watches for this file and ends the claude process it started itself,
// so nobody has to trust a recorded pid.
function interruptPath(session: Session): string {
  return join(stateRoot(), "locks", digest(continueLock(session)) + ".interrupt");
}

// Records

function encode(pairs: Record<string, string>): string {
  return Object.entries(pairs)
    .filter(([, value]) => value !== "")
    .map(([key, value]) => key + "=" + value.replace(/[%\s]/g, encodeURIComponent))
    .join(" ");
}

function decode(cell: string): Record<string, string> {
  return Object.fromEntries(
    cell.split(" ").map((pair) => {
      const at = pair.indexOf("=");
      const value = pair.slice(at + 1);
      try {
        return [pair.slice(0, at), decodeURIComponent(value)];
      } catch {
        return [pair.slice(0, at), value];
      }
    })
  );
}

function parseFlags(text: string | undefined): string[] {
  try {
    const flags = JSON.parse(text ?? "[]");
    return Array.isArray(flags) ? flags.map(String) : [];
  } catch {
    return [];
  }
}

const warned = new Set<string>();

function warn(message: string): void {
  if (!warned.has(message)) console.error("pstack-run: " + message);
  warned.add(message);
}

/** Sessions in the order they started. Skips every row and file pstack-run did not write. */
function readSessions(folder: string): Session[] {
  const sessions = new Map<string, Session>();
  if (!existsSync(folder)) return [];
  for (const name of readdirSync(folder).sort()) {
    if (!name.endsWith(".tsv") || name.endsWith(".trail.tsv")) continue;
    const file = join(folder, name);
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      warn("skipped " + file + ", " + (error as Error).message);
      continue;
    }
    for (const line of text.split("\n")) {
      const [ts = "", phase, , , evidence = "", result = ""] = line.split("\t");
      if (phase !== PHASE) continue;
      const row = decode(evidence);
      const id = row["id"];
      if (!id) continue;
      if (!/^[0-9a-f]+$/.test(id) || (row["session"] && !UUID.test(row["session"]))) {
        warn("ignored a row with a bad id in " + file);
        continue;
      }
      const last = { ts, event: row["event"] ?? "", result };
      const known = sessions.get(id);
      if (known) {
        sessions.set(id, { ...known, session: row["session"] || known.session, last: last.event === "identify" ? known.last : last });
      } else if (row["branch"] && row["worktree"]) {
        sessions.set(id, {
          file,
          id,
          session: row["session"] ?? "",
          role: row["role"] === "verifier" ? "verifier" : "owner",
          branch: row["branch"],
          name: row["name"] ?? "",
          worktree: row["worktree"],
          model: row["model"] ?? "",
          effort: row["effort"] ?? "",
          permissionMode: row["permission-mode"] ?? "",
          flags: parseFlags(row["flags"]),
          last,
        });
      }
    }
  }
  return [...sessions.values()];
}

function record(file: string, decision: string, why: string, pairs: Record<string, string>, result: string): void {
  // Without its final newline a file would swallow the next row.
  if (existsSync(file) && !/(^|\n)$/.test(readFileSync(file, "utf8"))) appendFileSync(file, "\n");
  must(["bash", LOG, file, PHASE, decision, why, encode(pairs), result], "could not write " + file);
}

function findSession(folder: string, target: string): Session {
  const sessions = readSessions(folder);
  const found =
    sessions.find((session) => session.id === target || session.session === target) ??
    sessions.findLast((session) => session.branch === target);
  if (!found) throw new Error("no recorded session for " + target + " in " + folder);
  return found;
}

// Live state

function listAgents(): Agent[] {
  const agents = JSON.parse(must(["claude", "agents", "--json", "--all"], "claude agents failed"));
  if (!Array.isArray(agents)) throw new Error("claude agents --json did not print a list");
  return agents;
}

/**
 * Whether the Stop hook saw this session's turn end with nothing left to wake it.
 * claude agents can keep reporting "working" for such a session.
 */
function turnEnded(sessionId: string | undefined): boolean {
  try {
    const input = JSON.parse(readFileSync(join(stateRoot(), "turns", sessionId + ".json"), "utf8"));
    return !input.background_tasks?.length && !input.session_crons?.length;
  } catch {
    return false;
  }
}

function view(session: Session, agents: readonly Agent[], continuing = isContinuing(session)): View {
  const mine = agents.filter((agent) => agent.id === session.id || (session.session && agent.sessionId === session.session));
  const background = mine.find((agent) => agent.kind === "background");
  const foreground = mine.find((agent) => agent.kind !== "background" && agent.pid !== undefined);
  const alive = continuing || foreground !== undefined || background?.pid !== undefined;
  // claude -p does not update the background entry, so after it the record is what knows the outcome.
  const recorded = !alive && session.last.event !== "start";

  let state: string;
  if (continuing) state = "continuing";
  else if (foreground) state = "open in another process";
  else if (!background) state = "gone";
  else if (recorded) state = session.last.event === "stop" ? "stopped" : /^done/.test(session.last.result) ? "done" : "failed";
  else if (background.state === "working" && background.pid === undefined) state = "failed, its process is gone";
  else if (background.state === "working" && background.status === "idle" && turnEnded(background.sessionId)) state = "done";
  else state = background.state ?? "unknown";

  const working = continuing || foreground?.status === "busy" || state === "working" || background?.status === "busy";
  return {
    state,
    working,
    blocked: !working && state === "blocked",
    alive,
    waitingFor: background?.waitingFor ?? "",
  };
}

function label(live: View): string {
  return live.state + (live.waitingFor ? " (" + live.waitingFor + ")" : "");
}

function table(rows: readonly (readonly string[])[]): string {
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()).join("\n");
}

// What wait already told the root, one file per session so that nothing is shared between writers.

function stopMark(session: Session, live: View): string {
  return live.blocked ? ["blocked", session.last.ts, live.waitingFor, lastMessage(session)].join(" ") : "ended " + session.last.ts;
}

/** The newest message in the session's transcript, which differs between one prompt and the next. */
function lastMessage(session: Session): string {
  const projects = join(process.env["CLAUDE_CONFIG_DIR"] || join(homedir(), ".claude"), "projects");
  try {
    const transcript = readFileSync(join(projects, session.worktree.replace(/[^A-Za-z0-9]/g, "-"), session.session + ".jsonl"), "utf8");
    for (const line of transcript.trimEnd().split("\n").reverse()) {
      const entry = JSON.parse(line);
      if (entry.type === "user" || entry.type === "assistant") return entry.uuid;
    }
  } catch {
    // Without a transcript only waitingFor tells two prompts apart.
  }
  return "";
}

function reportedPath(folder: string, id: string): string {
  return join(stateRoot(), "reported", digest(folder), id);
}

function markReported(folder: string, id: string, mark: string): void {
  const path = reportedPath(folder, id);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, mark);
}

function wasReported(folder: string, id: string, mark: string): boolean {
  const path = reportedPath(folder, id);
  return existsSync(path) && readFileSync(path, "utf8") === mark;
}

/** The root ran continue or stop itself, so it already knows how they ended. */
function markEndedByRoot(folder: string, id: string): void {
  const session = findSession(folder, id);
  markReported(folder, id, "ended " + session.last.ts);
}

// Commands

function readPrompt(path: string): string {
  const prompt = readFileSync(path, "utf8");
  if (!prompt.trim()) throw new Error(path + " is empty");
  return prompt;
}

function sessionFlags(session: Pick<Session, "role" | "model" | "effort" | "permissionMode" | "flags">, folder: string): string[] {
  return [
    "--add-dir", folder,
    "--settings", JSON.stringify({ env: { PSTACK_ROLE: session.role } }),
    "--model", session.model,
    "--effort", session.effort,
    ...(session.permissionMode ? ["--permission-mode", session.permissionMode] : []),
    ...session.flags,
  ];
}

interface Worktree {
  readonly path: string;
  readonly branch: string;
}

function listWorktrees(): Worktree[] {
  return must(["git", "worktree", "list", "--porcelain"], "git worktree list failed")
    .split("\n\n")
    .map((block) => ({
      path: /^worktree (.*)$/m.exec(block)?.[1] ?? "",
      branch: /^branch refs\/heads\/(.*)$/m.exec(block)?.[1] ?? "",
    }));
}

function kickoff(options: { branch: string; exists: boolean; sha: string; ports: string; folder: string; role: Role; prompt: string }): string {
  const branch = shellQuote(options.branch);
  const trail = join(options.folder, options.branch.replaceAll("/", "-") + ".trail.tsv");
  return [
    "Read " + WORKER + " before anything else.",
    "",
    "You are the " + options.role + " on branch " + options.branch + ", in a git worktree of your own. Confirm that first: `git rev-parse --path-format=absolute --git-dir --git-common-dir` prints two different paths. If it does not, change nothing and stop.",
    options.exists
      ? "The branch exists and may hold earlier work. Run `git checkout " + branch + "` and work only there. Its base is " + options.sha + "."
      : "Run `git checkout -b " + branch + " " + options.sha + "` and work only on that branch.",
    ...(options.ports ? ["Anything you start listens only on ports " + options.ports + "."] : []),
    "Trails go in " + options.folder + ". Keep your decision trail at " + trail + ". The folder is outside your worktree, where the edit tools are refused, so add rows through Bash with " + LOG + ".",
    "",
    options.prompt,
  ].join("\n");
}

function refuseFlags(flags: readonly string[]): void {
  const refused = flags.find((flag) => REFUSED_FLAG.test(flag));
  if (refused) throw new UsageError(refused + " can't be passed on. The permission mode is start's own --permission-mode, and --settings carries PSTACK_ROLE");
}

async function start(args: string[], claudeFlags: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      name: { type: "string" },
      branch: { type: "string" },
      base: { type: "string" },
      "prompt-file": { type: "string" },
      role: { type: "string", default: "owner" },
      model: { type: "string" },
      effort: { type: "string" },
      "permission-mode": { type: "string", default: "" },
      ports: { type: "string", default: "" },
      dir: { type: "string" },
    },
  });
  const { name, branch, base, ports } = values;
  const promptFile = values["prompt-file"];
  if (!name || !branch || !base || !promptFile) throw new UsageError("start needs --name, --branch, --base and --prompt-file");
  if (values.role !== "owner" && values.role !== "verifier") throw new UsageError("--role is owner or verifier");
  const role: Role = values.role;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name)) throw new UsageError("--name takes letters, digits, dots, dashes and underscores, 64 at most");
  if (ports && !/^\d+-\d+$/.test(ports)) throw new UsageError("--ports takes <first>-<last>");
  if (branch.endsWith(".trail")) throw new UsageError("--branch can't end in .trail, because its record would look like a trail");
  refuseFlags(claudeFlags);
  must(["git", "check-ref-format", "--branch", branch], "not a branch name: " + branch);

  const top = must(["git", "rev-parse", "--show-toplevel"], "start runs inside a git checkout");
  const common = must(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], "start runs inside a git checkout");
  const sha = must(["git", "rev-parse", "--verify", "--end-of-options", base + "^{commit}"], "--base is not a commit here: " + base);
  const checkout = mainCheckout() ?? top;
  const folder = recordFolder(values.dir);
  const file = join(folder, branch.replaceAll("/", "-") + ".tsv");
  const prompt = readPrompt(promptFile);

  // One start at a time per repository, so two can't both find the branch and the name free.
  const release = tryLock("start " + common, 120_000);
  if (!release) throw new Error("another pstack-run start has been running here for two minutes");
  try {
    const agents = listAgents();
    for (const session of readSessions(folder)) {
      if (session.branch !== branch) continue;
      const live = view(session, agents);
      if (live.alive || live.working || live.blocked)
        throw new Error(
          branch + " already has a live " + session.role + ": " + session.id + ", " + label(live) + ". Continue it, or run pstack-run stop " + session.id + " first."
        );
    }
    const worktrees = listWorktrees();
    const holder = worktrees.find((worktree) => worktree.branch === branch);
    if (holder)
      throw new Error(branch + " is checked out in " + holder.path + ". Continue that session, remove that worktree, or use a new branch.");
    const hasBranch = (ref: string) => run(["git", "show-ref", "--verify", "--quiet", "refs/heads/" + ref]).code === 0;
    // claude --worktree would quietly open a worktree that already has this name.
    if (hasBranch("worktree-" + name) || worktrees.some((worktree) => worktree.path.endsWith("/.claude/worktrees/" + name)))
      throw new Error("the name " + name + " is in use by an earlier worktree or its branch worktree-" + name + ". Pick another --name.");

    const brief = kickoff({ branch, exists: hasBranch(branch), sha, ports, folder, role, prompt });
    // An unattended run must not dirty the operator's checkout. Trails someone committed, and a --dir
    // that was there before, keep their own rules.
    const created = mkdirSync(folder, { recursive: true }) !== undefined;
    const ignore = join(folder, ".gitignore");
    if (!existsSync(ignore) && (created || (values.dir === undefined && run(["git", "ls-files"], folder).out === ""))) writeFileSync(ignore, "*\n");
    // The header goes in before the session can write, so two writers can't both add one.
    if (!existsSync(file)) copyFileSync(join(LOG_DIR, "references", "decision-log-template.tsv"), file, COPYFILE_EXCL);

    const session = {
      role,
      model: values.model ?? ROLE_DEFAULTS[role].model,
      effort: values.effort ?? ROLE_DEFAULTS[role].effort,
      permissionMode: values["permission-mode"],
      flags: claudeFlags,
    };
    // The prompt comes right after --bg, where no flag that takes a list can swallow it.
    const launched = run(["claude", "--bg", brief, "--worktree", name, "--name", name, ...sessionFlags(session, folder)], top);
    const id = /backgrounded · ([0-9a-f]+)/.exec(launched.out)?.[1];
    if (launched.code !== 0 || !id) {
      const said = (launched.err + launched.out).trim();
      throw new Error(
        "claude did not start the session" + (launched.code === 0 ? ", or it did not print an id. Look for " + name + " in claude agents" : "") + ":\n" + said +
          (said.includes("Added folder not trusted") ? "\nLeave out --dir to use .audit in the repository's main checkout. --dir is only for a folder the operator has already trusted." : "")
      );
    }

    const worktree = join(checkout, ".claude", "worktrees", name);
    console.log("started " + role + " " + name + " on " + branch);
    console.log("id        " + id);
    console.log("worktree  " + worktree);
    try {
      record(
        file,
        "started " + role + " " + name + " on " + branch,
        "its brief is " + resolve(promptFile),
        {
          event: "start", id, role, branch, name, worktree, base: sha, ports,
          model: session.model, effort: session.effort, "permission-mode": session.permissionMode,
          flags: claudeFlags.length > 0 ? JSON.stringify(claudeFlags) : "",
        },
        "started"
      );
    } catch (error) {
      const stopped = await stopBackground(id).then(() => "so it was stopped", (problem) => "and it still runs: " + problem.message);
      throw new Error(id + " could not be recorded, " + stopped + "\n" + (error as Error).message);
    }

    let full = "";
    for (const deadline = Date.now() + LOOKUP_MS; ; await Bun.sleep(500)) {
      try {
        full = listAgents().find((agent) => agent.id === id)?.sessionId ?? "";
      } catch {
        // The session is on record, and continue can still look this up.
      }
      if (full || Date.now() >= deadline) break;
    }
    if (full) record(file, "found the full session id of " + name, "continue needs it", { event: "identify", session: full, id }, "started");
    console.log("session   " + (full || "not found in claude agents, so only the short id is recorded"));
    console.log("record    " + file);
    return 0;
  } finally {
    release();
  }
}

function status(args: string[]): number {
  const { values } = parseArgs({ args, options: { dir: { type: "string" }, json: { type: "boolean", default: false } } });
  const sessions = readSessions(recordFolder(values.dir));
  let agents: Agent[] | null = null;
  try {
    agents = listAgents();
  } catch (error) {
    console.error("pstack-run: live state unknown, " + (error as Error).message);
  }
  const rows = sessions.map((session) => {
    const live = agents && view(session, agents);
    return {
      branch: session.branch,
      role: session.role,
      name: session.name,
      id: session.id,
      session: session.session || null,
      state: live ? live.state : "unknown",
      waitingFor: live?.waitingFor || null,
      working: live ? live.working : null,
      worktree: session.worktree,
      worktreeExists: existsSync(session.worktree),
      last: session.last,
      record: session.file,
    };
  });
  if (values.json) console.log(JSON.stringify(rows, null, 2));
  else if (rows.length === 0) console.log("no recorded sessions");
  else
    console.log(
      table([
        ["BRANCH", "ROLE", "ID", "STATE", "LAST", "WORKTREE"],
        ...rows.map((row) => [
          row.branch, row.role, row.id,
          row.state + (row.waitingFor ? " (" + row.waitingFor + ")" : ""),
          row.last.ts + " " + row.last.event + ": " + row.last.result,
          row.worktree + (row.worktreeExists ? "" : " (gone)"),
        ]),
      ])
    );
  return 0;
}

async function wait(args: string[]): Promise<number> {
  const { values } = parseArgs({ args, options: { dir: { type: "string" }, timeout: { type: "string" } } });
  const minutes = values.timeout === undefined ? Infinity : Number(values.timeout);
  if (!(minutes > 0)) throw new UsageError("--timeout takes minutes");
  const folder = recordFolder(values.dir);
  const deadline = Date.now() + minutes * 60_000;

  for (let failures = 0; ; await Bun.sleep(POLL_MS)) {
    const sessions = readSessions(folder);
    let agents: Agent[];
    try {
      agents = listAgents();
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures >= 5) throw error;
      continue;
    }
    let open = false;
    let reported = false;
    for (const session of sessions) {
      const live = view(session, agents);
      if (live.working) {
        open = true;
        rmSync(reportedPath(folder, session.id), { force: true });
        continue;
      }
      if (live.blocked) open = true;
      const mark = stopMark(session, live);
      if (wasReported(folder, session.id, mark)) continue;
      if (findSession(folder, session.id).last.ts !== session.last.ts) {
        // A continue or stop ended while this pass ran. The next pass sees it whole.
        open = true;
        continue;
      }
      markReported(folder, session.id, mark);
      reported = true;
      console.log(session.branch + " (" + session.role + " " + session.id + "): " + label(live) + (live.blocked ? ", claude attach " + session.id : ""));
    }
    if (reported) return 0;
    if (!open) {
      console.log("no recorded session is working");
      return 0;
    }
    if (Date.now() >= deadline) {
      console.log("nothing stopped in " + minutes + " minutes");
      return 124;
    }
  }
}

/** Called while holding the continue lock, so a process found here is not a pstack-run continue. */
function refuseIfOpenElsewhere(session: Session, agents: readonly Agent[]): void {
  const other = agents.find((agent) => agent.kind !== "background" && agent.pid !== undefined && session.session && agent.sessionId === session.session);
  if (other)
    throw new Error(session.id + " is open in another process (pid " + other.pid + ") that no pstack-run is running. Close it there first.");
}

/** Asks the pstack-run that is continuing this session to end its claude process. */
function interruptContinue(session: Session): void {
  writeFileSync(interruptPath(session), "");
}

async function stopBackground(id: string): Promise<void> {
  must(["claude", "stop", id], "claude stop " + id + " failed");
  for (const deadline = Date.now() + 30_000; ; await Bun.sleep(250)) {
    if (!listAgents().some((agent) => agent.id === id && agent.pid !== undefined)) return;
    if (Date.now() >= deadline) throw new Error(id + " is still running 30 seconds after claude stop");
  }
}

async function continueSession(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { "prompt-file": { type: "string" }, stop: { type: "boolean", default: false }, dir: { type: "string" } },
  });
  const [target] = positionals;
  const promptFile = values["prompt-file"];
  if (!target || positionals.length > 1 || !promptFile) throw new UsageError("continue needs one branch or id, and --prompt-file");
  const folder = recordFolder(values.dir);
  let session = findSession(folder, target);
  const prompt = readPrompt(promptFile);
  const refused = session.flags.find((flag) => REFUSED_FLAG.test(flag));
  if (refused) throw new Error("the record of " + session.id + " asks for " + refused + ", which start refuses");
  if (session.permissionMode === "bypassPermissions") {
    console.error("pstack-run: continue takes no bypassPermissions from a record, so this turn runs in the default permission mode");
    session = { ...session, permissionMode: "" };
  }
  if (!existsSync(session.worktree))
    throw new Error("the worktree of " + session.id + " is gone: " + session.worktree + ". Start a new session on a new branch from the last pushed head.");

  let release = tryLock(continueLock(session), 0);
  if (!release) {
    if (!values.stop) throw new Error(session.id + " is working under another pstack-run continue. Wait for it, or pass --stop to interrupt it.");
    interruptContinue(session);
    release = tryLock(continueLock(session), 60_000);
    if (!release) throw new Error("the running continue of " + session.id + " did not end within a minute");
  }
  try {
    rmSync(interruptPath(session), { force: true });
    const agents = listAgents();
    const background = agents.find((agent) => agent.id === session.id);
    const full = session.session || background?.sessionId;
    if (!full) throw new Error("the full session id of " + session.id + " was never recorded and claude agents no longer lists it, so it can't be resumed");
    session = { ...session, session: full };
    refuseIfOpenElsewhere(session, agents);
    if (background?.pid !== undefined) {
      const live = view(session, agents, false);
      if (!values.stop && background.status === "waiting")
        throw new Error(session.id + " is waiting on: " + (live.waitingFor || "a dialog") + ". Answer it with claude attach " + session.id + ", or pass --stop to drop it.");
      if (!values.stop && live.working)
        throw new Error(session.id + " is working. Wait for it, or pass --stop to interrupt it.");
      await stopBackground(session.id);
    }

    const child = Bun.spawn(
      ["claude", "-p", "--resume", full, "--output-format", "json", ...sessionFlags(session, folder), "--", prompt],
      {
        cwd: session.worktree,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "inherit",
        // By default claude -p drops background work after ten idle minutes.
        env: { ...process.env, CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: "0" },
      }
    );
    let interrupted = false;
    const interrupt = () => {
      if (interrupted) return;
      interrupted = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 20_000).unref();
    };
    const watcher = setInterval(() => existsSync(interruptPath(session)) && interrupt(), 250);
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, interrupt);
    const output = await new Response(child.stdout).text();
    const code = await child.exited;
    clearInterval(watcher);

    let report: { is_error?: boolean; total_cost_usd?: number; permission_denials?: unknown[] } | null = null;
    try {
      report = JSON.parse(output);
    } catch {
      // An interrupted or failed run prints no JSON, and the exit code says so.
    }
    const ok = code === 0 && report !== null && !report.is_error;
    const denials = report?.permission_denials?.length ?? 0;
    const result = interrupted && !ok ? "interrupted" : ok ? "done" + (denials ? ", " + denials + " permission denials" : "") : "failed (exit " + code + ")";
    record(
      session.file,
      "continued " + session.role + " " + session.name + " on " + session.branch,
      "its prompt is " + resolve(promptFile),
      { event: "continue", session: full, id: session.id, "total-cost-usd": report?.total_cost_usd?.toFixed(4) ?? "" },
      result
    );
    markEndedByRoot(folder, session.id);
    if (output.trim()) console.log(output.trim());
    if (!ok) console.error("pstack-run: " + result);
    return ok ? 0 : code || 1;
  } finally {
    release();
  }
}

async function stop(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { dir: { type: "string" } } });
  const [target] = positionals;
  if (!target || positionals.length > 1) throw new UsageError("stop needs one branch or id");
  const folder = recordFolder(values.dir);
  const session = findSession(folder, target);

  let release = tryLock(continueLock(session), 0);
  if (!release) {
    interruptContinue(session);
    release = tryLock(continueLock(session), 60_000);
    if (!release) throw new Error("the running continue of " + session.id + " did not end within a minute");
  }
  try {
    rmSync(interruptPath(session), { force: true });
    const agents = listAgents();
    refuseIfOpenElsewhere(session, agents);
    const listed = agents.some((agent) => agent.id === session.id);
    if (listed) await stopBackground(session.id);
    record(
      session.file,
      "stopped " + session.role + " " + session.name + " on " + session.branch,
      "pstack-run stop",
      { event: "stop", session: session.session, id: session.id },
      listed ? "stopped" : "already gone"
    );
    markEndedByRoot(folder, session.id);
    console.log("stopped " + session.id + " on " + session.branch + ". Its worktree stays at " + session.worktree);
    return 0;
  } finally {
    release();
  }
}

/** The checkout the repository's linked worktrees hang off, or this one when that is a bare repository. */
function mainCheckout(): string | null {
  const main = /^worktree (.*)$/m.exec(run(["git", "worktree", "list", "--porcelain"]).out)?.[1];
  for (const cwd of [main, "."]) {
    const top = cwd && run(["git", "-C", cwd, "rev-parse", "--show-toplevel"]);
    if (top && top.code === 0) return top.out.trim();
  }
  return null;
}

function recordFolder(dir: string | undefined): string {
  return dir === undefined ? join(mainCheckout() ?? process.cwd(), ".audit") : resolve(dir);
}

async function doneCheck(args: string[], command: string[]): Promise<number> {
  const [action, ...rest] = args;
  if (action === "set") {
    if (rest.length > 0 || command.length === 0) throw new UsageError("done-check set takes its command after --");
    await setCheck(command);
  } else if (action === "clear") {
    const { values } = parseArgs({ args: rest, options: { reason: { type: "string" } } });
    if (!values.reason?.trim()) throw new UsageError("done-check clear needs --reason");
    clearCheck(values.reason);
  } else if (action === "show") {
    await showCheck();
  } else {
    throw new UsageError("done-check takes set, clear or show");
  }
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  const split = argv.indexOf("--");
  const [command, ...args] = split === -1 ? argv : argv.slice(0, split);
  const rest = split === -1 ? [] : argv.slice(split + 1);
  if (command === undefined || command === "help" || [command, ...args].some((arg) => arg === "--help" || arg === "-h")) {
    console.log(HELP);
    return command === undefined ? 2 : 0;
  }
  try {
    if (split !== -1 && command !== "start" && command !== "done-check") throw new UsageError(command + " takes nothing after --");
    switch (command) {
      case "start":
        return await start(args, rest);
      case "status":
        return status(args);
      case "wait":
        return await wait(args);
      case "continue":
        return await continueSession(args);
      case "stop":
        return await stop(args);
      case "done-check":
        return await doneCheck(args, rest);
      case "stop-hook":
        await stopHook();
        return 0;
      default:
        throw new UsageError("unknown command " + command);
    }
  } catch (error) {
    const usage = error instanceof UsageError || String((error as { code?: string }).code).startsWith("ERR_PARSE_ARGS");
    console.error("pstack-run: " + (error as Error).message + (usage ? "\nRun pstack-run --help for usage." : ""));
    return usage ? 2 : 1;
  }
}

if (import.meta.main) {
  // The wrapper starts Bun outside the caller's folder.
  const cwd = process.env["PSTACK_RUN_CWD"];
  if (cwd) {
    process.chdir(cwd);
    process.env["PWD"] = cwd;
    delete process.env["PSTACK_RUN_CWD"];
  }
  process.exitCode = await main(process.argv.slice(2));
}
