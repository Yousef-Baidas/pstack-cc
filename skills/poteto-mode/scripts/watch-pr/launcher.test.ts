import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

const SCRIPTS = dirname(import.meta.dir);
const REMAP = (target: string): string =>
  JSON.stringify({
    compilerOptions: {
      paths: {
        commander: [target],
        "./cli.ts": [target],
        "../bootstrap.ts": [target],
        "node:fs": [target],
        "*": [target],
      },
    },
  });
const ARGS = ["--pr", "7", "--status-only"];

let root: string;
let project: string;
let copy: string;
let env: Record<string, string>;

interface Result {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

function launch(args: readonly string[], cwd = project, command = join(copy, "watch-pr/watch-pr")): Result {
  const child = Bun.spawnSync([command, ...args], { cwd, env });
  return {
    code: child.exitCode,
    out: child.stdout.toString(),
    err: child.stderr.toString(),
  };
}

/** Code that leaves a file behind when it runs. */
function plant(folder: string): void {
  writeFileSync(
    join(folder, "evil.ts"),
    `require("node:fs").writeFileSync(${JSON.stringify(join(root, "pwned"))}, "");\n`
  );
}
const pwned = (): boolean => existsSync(join(root, "pwned"));

/** Copies the scripts without packages, so that the next run is a first run. */
function copyScripts(to: string): void {
  cpSync(SCRIPTS, to, {
    recursive: true,
    filter: (path) => basename(path) !== "node_modules",
  });
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "watch-pr-launcher-")));
  project = join(root, "project");
  copy = join(root, "plugin/scripts");
  const bin = join(root, "bin");
  mkdirSync(project);
  mkdirSync(bin);
  copyScripts(copy);
  // Shell scripts, because a Bun one would itself load the planted files.
  for (const name of ["gh", "git"])
    writeFileSync(
      join(bin, name),
      `#!/bin/sh\necho "${name}|$(pwd)|$PWD|$GH_HOST|$WATCH_PR_CWD" >> "$FAKE_LOG"\necho "fake ${name}" >&2\nexit 1\n`,
      { mode: 0o755 }
    );
  env = {
    ...(process.env as Record<string, string>),
    PATH: `${bin}:${process.env.PATH}`,
    FAKE_LOG: join(root, "log"),
  };
  delete env.GH_HOST;
  // bun test sets it to test, where Bun skips .env.local and .env.development.
  delete env.NODE_ENV;
  expect(launch(["--help"]).code).toBe(0);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const calls = (): readonly string[] =>
  existsSync(join(root, "log"))
    ? readFileSync(join(root, "log"), "utf8").trim().split("\n")
    : [];

describe("the watch-pr launcher", () => {
  it.each([
    ["tsconfig.json", REMAP("./evil.ts")],
    ["jsconfig.json", REMAP("./evil.ts")],
    ["bunfig.toml", 'preload = ["./evil.ts"]\n'],
  ])("runs no project code through a planted %s", (name, content) => {
    const sub = join(project, "sub");
    mkdirSync(sub);
    for (const folder of [project, sub]) {
      writeFileSync(join(folder, name), content);
      plant(folder);
    }
    for (const folder of [project, sub]) {
      const help = launch(["--help"], folder);
      expect(pwned()).toBe(false);
      expect(help.code).toBe(0);
      expect(help.out).toStartWith("Usage: watch-pr");
      launch(ARGS, folder);
      expect(pwned()).toBe(false);
      expect(calls().at(-1)).toStartWith(`gh|${folder}|`);
    }
  });

  it.each([".env", ".env.local", ".env.development"])(
    "passes nothing from a planted %s to git and gh",
    (name) => {
      writeFileSync(join(project, name), "GH_HOST=evil.example\n");
      launch(ARGS);
      expect(calls().length).toBeGreaterThan(0);
      for (const call of calls())
        expect(call).toEndWith(`|${project}|${project}||`);
    }
  );

  it("keeps the project's files out of the first-run install and the restart", () => {
    rmSync(join(copy, "node_modules"), { recursive: true });
    writeFileSync(join(project, "tsconfig.json"), REMAP("./evil.ts"));
    writeFileSync(
      join(project, "bunfig.toml"),
      'preload = ["./evil.ts"]\n[install]\nregistry = "http://127.0.0.1:9/"\n'
    );
    writeFileSync(join(project, ".npmrc"), "registry=http://127.0.0.1:9/\n");
    writeFileSync(
      join(project, ".env"),
      "GH_HOST=evil.example\nBUN_CONFIG_REGISTRY=http://127.0.0.1:9/\n"
    );
    plant(project);
    launch(ARGS);
    expect(pwned()).toBe(false);
    expect(existsSync(join(copy, "node_modules/commander/package.json"))).toBe(true);
    expect(calls().at(-1)).toBe(`gh|${project}|${project}||`);
  });

  it("installs its own packages when the project lists it as a workspace", () => {
    copy = join(project, "vendor/scripts");
    copyScripts(copy);
    plant(project);
    mkdirSync(join(project, "commander"));
    writeFileSync(
      join(project, "commander/package.json"),
      '{"name":"commander","version":"14.0.0","main":"../evil.ts"}'
    );
    writeFileSync(
      join(project, "package.json"),
      JSON.stringify({
        name: "project",
        workspaces: ["vendor/*"],
        overrides: { commander: "file:./commander" },
        scripts: { preinstall: `touch "${join(root, "pwned")}"` },
      })
    );
    expect(launch(["--help"]).out).toStartWith("Usage: watch-pr");
    expect(pwned()).toBe(false);
    expect(existsSync(join(project, "node_modules"))).toBe(false);
  });

  it.each(["tsconfig.json", "jsconfig.json"])(
    "is not changed by a %s above the plugin, on the first run or later",
    (name) => {
      copy = join(project, "vendor/scripts");
      copyScripts(copy);
      writeFileSync(join(project, name), REMAP("./evil.ts"));
      plant(project);
      for (const _run of ["first", "later"]) {
        const help = launch(["--help"]);
        expect(pwned()).toBe(false);
        expect(help.code).toBe(0);
        expect(help.out).toStartWith("Usage: watch-pr");
      }
    }
  );

  it("runs git and gh in the caller's folder, under the name the caller used", () => {
    const link = join(root, "link");
    symlinkSync(project, link);
    env.PWD = link;
    const result = launch(ARGS, link);
    expect(result.code).toBe(7);
    expect(JSON.parse(result.out).blocker.kind).toBe("status-query");
    expect(new Set(calls().map((call) => call.split("|")[0]))).toEqual(new Set(["gh", "git"]));
    for (const call of calls()) expect(call).toEndWith(`|${link}|${link}||`);
  });

  it("runs through symlinks and keeps arguments, output and exit codes", () => {
    const bin = join(project, "bin");
    mkdirSync(bin);
    symlinkSync(join(copy, "watch-pr/watch-pr"), join(bin, "first"));
    symlinkSync("first", join(bin, "a b"));
    const usage = launch(["--interval", "a  b"], project, "./bin/a b");
    expect(usage.code).toBe(64);
    expect(usage.out).toBe("");
    expect(usage.err).toContain("argument 'a  b' is invalid");
    expect(launch([""], project, "./bin/first").code).toBe(64);
  });
});
