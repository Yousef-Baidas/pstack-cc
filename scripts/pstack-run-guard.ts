import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

// A session that can write its own saved launch settings can widen its permissions for the next
// continue. start and continue put this hook and a deny rule in the session's --settings. The rule
// holds for the file tools and the Bash writes Claude Code recognizes. This hook reads the text of
// other commands, so it stops a plain command, not one written to hide the path.

const FILE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
export const GUARDED_TOOLS = "^(Bash|PowerShell|Monitor|Edit|Write|MultiEdit|NotebookEdit|mcp__.*)$";
// Stands for text only the shell knows, such as a variable set elsewhere.
const UNKNOWN = "\0";
const MAX_BASES = 50;

/** Where a path lies, seen from the state folder. "above" is any folder that holds it. */
type Relation = "inside" | "parent" | "above" | "elsewhere";

const segments = (path: string) => path.split("/").filter(Boolean);

function segmentMatches(pattern: string, name: string): boolean {
  if (!/[*?[\0]/.test(pattern)) return pattern === name;
  if (name.startsWith(".") && /^[*?[]/.test(pattern)) return false;
  const source = pattern.replace(/[.+^${}()|\\]/g, "\\$&").replace(/[*\0]/g, ".*").replaceAll("?", ".").replaceAll("[!", "[^");
  try {
    return new RegExp("^" + source + "$", "s").test(name);
  } catch {
    return false;
  }
}

function relation(path: string, state: string): Relation {
  const mine = segments(path);
  const target = segments(state);
  for (const [index, name] of target.entries()) {
    const pattern = mine[index];
    if (pattern === undefined) return index === target.length - 1 && !/[*?[\0]/.test(path) ? "parent" : "above";
    if (pattern === "**") return target.slice(index).some((rest) => rest.startsWith(".")) ? "elsewhere" : "inside";
    if (!segmentMatches(pattern, name)) return "elsewhere";
  }
  return "inside";
}

const ORDER: readonly Relation[] = ["inside", "parent", "above", "elsewhere"];

class Guard {
  readonly #real = new Map<string, string>();
  readonly #state: string;

  constructor(state: string) {
    this.#state = resolve(state);
  }

  /** The path with its symlinks followed, as far as it exists. */
  #follow(path: string): string {
    const known = this.#real.get(path);
    if (known !== undefined) return known;
    let real = path;
    try {
      real = realpathSync(path);
    } catch {
      if (dirname(path) !== path) real = join(this.#follow(dirname(path)), basename(path));
    }
    this.#real.set(path, real);
    return real;
  }

  where(path: string): Relation {
    const real = this.#follow(this.#state);
    const found = [relation(path, this.#state), relation(path, real), relation(this.#follow(path), real)];
    return ORDER.find((one) => found.includes(one))!;
  }

  /** What a command does with the state folder, or null when nothing in its text points there. */
  command(text: string, cwd: string): string | null {
    // A path that a script joins from its parts, such as join(home, ".local", "state", "pstack-cc").
    const [parent, name] = [basename(dirname(this.#state)), basename(this.#state)].map((part) => part.replace(/[^\w]/g, "\\$&"));
    const gap = "[\"'\\x60\\s]*[/,+)][\"'\\x60\\s(/]*";
    const joined = new RegExp("(?<![\\w-])(" + parent + gap + name + "(?![\\w.-])|pstack-cc/+sessions(?![\\w-]))");
    const plain = this.#expand(text.replace(/\\\r?\n/g, "").replace(/["'\\]/g, ""), cwd);
    if (joined.test(text) || joined.test(plain)) return "names";

    const words = new Set(plain.split(/\s+/).flatMap(braces).flatMap(pieces));
    const bases = new Set([cwd]);
    // A folder above the state folder can be where a later relative path starts, as after cd.
    for (const base of bases) {
      for (const word of words) {
        const path = resolve(base, word);
        const where = this.where(path);
        if (where === "inside") return "names";
        if (where === "parent") return "names the folder above";
        if (where === "above" && !path.includes(UNKNOWN) && bases.size < MAX_BASES) bases.add(path);
      }
    }

    // Only a change of folder moves ".". A "/" or "~/" elsewhere in the text does not.
    const starts = new Set([cwd]);
    for (const [, how, to = ""] of plain.matchAll(/(?<![^\s;&|(\x60])(?:(cd|pushd|chdir|--chdir|--directory)(?![^\s;&|)=\x60])|-C)(?:[ \t=]*(?:-\S*[ \t]+)*([^\s;&|()]+))?/g)) {
      const next = (to ? braces(to).flatMap(pieces) : how === "cd" ? [homedir()] : []).flatMap((word) => [...starts].map((start) => resolve(start, word)));
      // Only the shell knows where cd $(...) goes, so any folder named in the text will do.
      for (const path of /[$\0\x60]/.test(to) ? [...next, ...bases] : next) if (starts.size < MAX_BASES || this.where(path) !== "elsewhere") starts.add(path);
    }

    const viaXargs = /\bxargs\b/.test(plain);
    for (const command of plain.split(/[;&|\n()\x60]+/)) {
      const changed = changedPaths(command.split(/\s+/).filter(Boolean), viaXargs).flatMap(braces).flatMap(pieces);
      for (const word of changed) for (const start of starts) if (this.where(resolve(start, word)) !== "elsewhere") return "moves, deletes or rewrites a folder that holds";
    }
    return null;
  }

  #expand(text: string, cwd: string): string {
    const values = new Map<string, string>();
    for (const [name, value] of Object.entries(process.env)) if (value !== undefined) values.set(name, value);
    values.set("HOME", homedir());
    values.set("PWD", cwd);
    values.set("XDG_STATE_HOME", dirname(this.#state));
    for (const [, name, value] of text.matchAll(/(?:^|[\s;&|(])(\w+)=([^\s;&|)]*)/g)) values.set(name!, value!);
    let out = text;
    // Values can name other variables. A few rounds are enough, and a loop must end.
    for (let round = 0; round < 5 && out.includes("$"); round++) {
      out = out
        .replace(/\$\{(\w+)(?::?[-=+?]([^{}]*))?[^{}]*\}/g, (_, name, other) => values.get(name) || (other ?? UNKNOWN))
        .replace(/\$(\w+)/g, (_, name) => values.get(name) ?? UNKNOWN);
      if (out.length > 1_000_000) throw new Error("the command is too long to check");
    }
    return out;
  }
}

/** a{b,c}d as ab d and ac d, the way a shell does it. */
function braces(word: string): string[] {
  let words = [word];
  for (let round = 0; round < 6; round++) {
    words = words.flatMap((one) => {
      const [whole, inner] = /\{([^{}]*,[^{}]*)\}/.exec(one) ?? [];
      return whole === undefined ? [one] : inner!.split(",").map((part) => one.split(whole).join(part));
    });
    if (words.length > 200) break;
  }
  return words;
}

/** The parts of a word that can be a path, with ~ filled in. */
function pieces(word: string): string[] {
  return word
    .split(/[;|&()<>{}\x60,=:]+/)
    .flatMap((piece) => (/^-\w[/~]/.test(piece) ? [piece, piece.slice(2)] : [piece]))
    .filter(Boolean)
    .map((piece) => {
      const [tilde = "", user] = /^~([\w.-]*)(?=\/|$)/.exec(piece) ?? [];
      return tilde && (!user || user === basename(homedir())) ? homedir() + piece.slice(tilde.length) : piece;
    });
}

/** The arguments a command moves or deletes, or may rewrite everything under. */
function changedPaths(words: readonly string[], viaXargs: boolean): string[] {
  const at = words.findIndex((word) => /^(rm|rmdir|unlink|shred|trash|trash-put|mv|rsync|find|fd|grep|rg)$/.test(basename(word)));
  if (at === -1) return [];
  const tool = basename(words[at]!);
  const args = words.slice(at + 1);
  const paths = args.filter((word) => !word.startsWith("-"));
  // The last one is where mv puts things, and moving a file to a home folder is harmless.
  if (tool === "mv") return args.some((word) => /^(-t|--target-directory)/.test(word)) ? paths : paths.slice(0, -1);
  if (tool === "rsync") return args.some((word) => word.startsWith("--del")) ? paths.slice(-1) : [];
  if (tool === "find" && (args[0] ?? "-").startsWith("-")) paths.push(".");
  if (/^(find|fd|grep|rg)$/.test(tool)) return viaXargs || args.some((word) => /^(-delete|-exec(dir)?|-ok(dir)?|-x|-X|--exec(-batch)?)$/.test(word)) && /^(find|fd)$/.test(tool) ? paths : [];
  return paths;
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(strings) : [];
}

function problem(state: string, input: { tool_name?: unknown; tool_input?: unknown; cwd?: unknown }): string | null {
  const { tool_name: tool, tool_input: given, cwd } = input;
  if (typeof tool !== "string" || typeof given !== "object" || given === null || typeof cwd !== "string") throw new Error("the hook input is not a tool call");
  const guard = new Guard(state);
  if (FILE_TOOLS.has(tool)) {
    const path = "file_path" in given ? given.file_path : "notebook_path" in given ? given.notebook_path : null;
    if (typeof path !== "string") throw new Error("the call names no file");
    return guard.where(resolve(cwd, path)) === "inside" ? "changes" : null;
  }
  // A description is not run.
  const { description: _, ...run } = given as Record<string, unknown>;
  return guard.command(strings(run).join("\n"), cwd);
}

/** Reads a PreToolUse hook's input and returns what to print. A call it can't check is refused. */
export function guardHook(state: string, text: string): string {
  let reason: string;
  try {
    const found = problem(state, JSON.parse(text));
    if (found === null) return "";
    reason =
      "pstack-run keeps this session's launch settings in " + state + ", and a session may not change them. This call " + found + (found === "changes" ? " a file there" : " that folder") +
      ". Use pstack-run status or done-check for what you need. If the call only mentions the path, as in a commit message, write that text to a file with the Write tool and pass the file.";
  } catch (error) {
    reason = "pstack-run could not check this call, so it is refused: " + (error as Error).message;
  }
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });
}
