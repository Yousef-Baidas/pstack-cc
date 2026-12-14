import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

// The Stop hook's own timeout in hooks/hooks.json is 600 s. The check has to end first.
const CHECK_TIMEOUT_MS = Number(process.env["PSTACK_DONE_CHECK_TIMEOUT_MS"] || 540_000);
const OUTPUT_CHARS = 4_000;
const WAITS = new Set(["subagent", "workflow", "monitor"]);
// A root waits for its owners through this background command.
const WAITING_COMMAND = /pstack-run["']?\s+(wait|continue)\b/;

interface DoneCheck {
  readonly command: readonly string[];
  readonly cwd: string;
  readonly setAt: string;
  readonly place: Place | null;
}

/** Where a folder sits in its repository, so the same spot can be found in another worktree. */
interface Place {
  readonly repo: string;
  readonly top: string;
  readonly subfolder: string;
}

type CheckRun =
  | { readonly kind: "exited"; readonly code: number; readonly output: string }
  | { readonly kind: "timed-out"; readonly output: string }
  | { readonly kind: "not-started"; readonly message: string };

// hooks/stop.sh builds the same path.
export function stateRoot(): string {
  return join(process.env["XDG_STATE_HOME"] || join(homedir(), ".local", "state"), "pstack-cc");
}

function checkPath(session: string): string {
  return join(stateRoot(), "done-check", session + ".json");
}

function currentSession(): string {
  const session = process.env["CLAUDE_CODE_SESSION_ID"] ?? "";
  if (!/^[A-Za-z0-9-]+$/.test(session))
    throw new Error("CLAUDE_CODE_SESSION_ID is not set. Run done-check from inside a Claude Code session.");
  return session;
}

function parseCheck(text: string): DoneCheck {
  const value = JSON.parse(text);
  if (!Array.isArray(value?.command) || value.command.length === 0 || typeof value.cwd !== "string")
    throw new Error("not a done check");
  return value;
}

/** The wrapper changed folder in between, so PWD has to be set again for every child. */
export function childEnv(cwd: string): Record<string, string | undefined> {
  return { ...process.env, PWD: cwd };
}

function findPlace(cwd: string): Place | null {
  try {
    const git = Bun.spawnSync(["git", "rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel", "--show-prefix"], { cwd, env: childEnv(cwd) });
    const [repo, top, subfolder = ""] = git.stdout.toString().split("\n");
    return git.exitCode === 0 && repo && top ? { repo, top, subfolder } : null;
  } catch {
    return null;
  }
}

/** The session can have moved into a worktree since the check was set, and its work is there. A worktree without the subfolder can't run the check. */
function currentFolder(check: DoneCheck, cwd: unknown): string {
  const now = typeof cwd === "string" && check.place ? findPlace(cwd) : null;
  const moved = now && now.repo === check.place?.repo ? resolve(now.top, check.place.subfolder) : check.cwd;
  return existsSync(moved) ? moved : check.cwd;
}

async function runCheck(check: DoneCheck): Promise<CheckRun> {
  const scratch = mkdtempSync(join(tmpdir(), "pstack-done-check-"));
  const outputPath = join(scratch, "output");
  // A file, not a pipe: a process the check leaves behind would hold a pipe open.
  const output = openSync(outputPath, "w");
  const tail = () => readFileSync(outputPath, "utf8").trimEnd().slice(-OUTPUT_CHARS);
  try {
    const child = Bun.spawn([...check.command], {
      cwd: check.cwd,
      env: childEnv(check.cwd),
      stdio: ["ignore", output, output],
      detached: true,
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      process.kill(-child.pid, "SIGKILL");
    }, CHECK_TIMEOUT_MS);
    const code = await child.exited;
    clearTimeout(timer);
    return timedOut ? { kind: "timed-out", output: tail() } : { kind: "exited", code, output: tail() };
  } catch (error) {
    return { kind: "not-started", message: error instanceof Error ? error.message : String(error) };
  } finally {
    closeSync(output);
    rmSync(scratch, { recursive: true, force: true });
  }
}

function describe(check: DoneCheck): string {
  return check.command.map((part) => (/^[\w@%+=:,./-]+$/.test(part) ? part : JSON.stringify(part))).join(" ");
}

function outcome(run: CheckRun): string {
  switch (run.kind) {
    case "exited":
      return run.code === 0 ? "passed" : "failed (exit " + run.code + ")";
    case "timed-out":
      return "timed out after " + CHECK_TIMEOUT_MS / 1000 + " s";
    case "not-started":
      return "could not start: " + run.message;
  }
}

export async function setCheck(command: readonly string[]): Promise<void> {
  const path = checkPath(currentSession());
  const cwd = process.cwd();
  const check: DoneCheck = { command, cwd, setAt: new Date().toISOString(), place: findPlace(cwd) };
  // Armed before the first run, so a Bash timeout during a slow check can't leave it unarmed.
  mkdirSync(join(stateRoot(), "done-check"), { recursive: true });
  writeFileSync(path + ".new", JSON.stringify(check) + "\n");
  renameSync(path + ".new", path);
  const run = await runCheck(check);
  if (run.kind === "not-started") {
    rmSync(path, { force: true });
    throw new Error("not armed, the check " + outcome(run) + "\nGive the command as separate words, or as: -- sh -c '<shell line>'");
  }
  if (run.output) console.log(run.output);
  console.log("armed: " + describe(check) + "\nin " + check.cwd + "\nfirst run " + outcome(run));}

export function clearCheck(reason: string): void {
  const path = checkPath(currentSession());
  if (!existsSync(path)) {
    console.log("no done check is set");
    return;
  }
  rmSync(path);
  console.log("disarmed: " + reason);
}

export async function showCheck(): Promise<void> {
  const file = Bun.file(checkPath(currentSession()));
  if (!(await file.exists())) {
    console.log("no done check is set");
    return;
  }
  const check = parseCheck(await file.text());
  console.log("armed: " + describe(check) + "\nin " + check.cwd + "\nset " + check.setAt);
}

function letGo(message: string): void {
  console.log(JSON.stringify({ systemMessage: "pstack-cc: " + message }));
}

/** Whether something in a Stop hook's input will wake the session again. */
export function isWaiting(input: { background_tasks?: unknown; session_crons?: unknown }): boolean {
  if (Array.isArray(input.session_crons) && input.session_crons.length > 0) return true;
  if (!Array.isArray(input.background_tasks)) return false;
  return input.background_tasks.some(
    (task) => WAITS.has(task?.type) || (task?.type === "shell" && WAITING_COMMAND.test(String(task.command)))
  );
}

/** Reads the Stop hook's input on stdin and prints its decision. Printing nothing lets the session stop. */
export async function stopHook(): Promise<void> {
  const path = checkPath(currentSession());
  let input;
  try {
    input = JSON.parse(await Bun.stdin.text());
    if (typeof input !== "object" || input === null) throw new Error();
  } catch {
    return letGo("the Stop hook's input was not JSON, so the done check did not run and this stop went through.");
  }
  if (input.session_id !== undefined && input.session_id !== process.env["CLAUDE_CODE_SESSION_ID"]) return;
  if (isWaiting(input)) return;

  let check: DoneCheck;
  try {
    check = parseCheck(readFileSync(path, "utf8"));
    check = { ...check, cwd: currentFolder(check, input.cwd) };
  } catch {
    return letGo("the done check in " + path + " can't be read, so it did not run and this stop went through.");
  }
  if (!(await Bun.file(check.cwd).stat().then((stat) => stat.isDirectory(), () => false)))
    return letGo("the done check's folder " + check.cwd + " is gone, so it did not run and this stop went through.");

  const run = await runCheck(check);
  if (run.kind === "exited" && run.code === 0) {
    rmSync(path, { force: true });
    return letGo("the done check passed and is disarmed: " + describe(check));
  }
  const clear = JSON.stringify(join(import.meta.dir, "pstack-run")) + " done-check clear --reason <text>";
  console.log(
    JSON.stringify({
      decision: "block",
      reason: [
        "The done check " + outcome(run) + ": " + describe(check) + "\nin " + check.cwd,
        run.kind === "not-started" ? "" : run.output,
        "Fix what it reports, then stop again. Only for a real dead end, or when the operator told you to stop, run: " + clear,
      ]
        .filter(Boolean)
        .join("\n\n"),
    })
  );
}
