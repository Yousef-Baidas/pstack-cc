import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scriptsDirectory = import.meta.dir;
const nodeModulesDirectory = join(scriptsDirectory, "node_modules");
const commanderPackagePath = join(
  nodeModulesDirectory,
  "commander",
  "package.json"
);
const installKeyPath = join(
  nodeModulesDirectory,
  ".poteto-mode-tools-install-key"
);

function currentInstallKey(): string {
  return createHash("sha256")
    .update(readFileSync(join(scriptsDirectory, "package.json")))
    .update("\0")
    .update(readFileSync(join(scriptsDirectory, "bun.lock")))
    .digest("hex");
}

/**
 * Installs in a temporary folder. When this plugin sits inside a project whose package.json lists
 * it as a workspace, `bun install` here would run that project's scripts and use its overrides.
 */
function install(): void {
  const temporary = mkdtempSync(join(tmpdir(), "poteto-mode-tools-"));
  try {
    for (const name of ["package.json", "bun.lock"])
      copyFileSync(join(scriptsDirectory, name), join(temporary, name));
    const result = Bun.spawnSync(
      [process.execPath, "install", "--frozen-lockfile"],
      { cwd: temporary }
    );
    if (result.exitCode !== 0) {
      process.stdout.write(result.stdout);
      process.stderr.write(result.stderr);
      throw new Error(
        `bun install --frozen-lockfile exited with status ${result.exitCode}`
      );
    }
    rmSync(nodeModulesDirectory, { recursive: true, force: true });
    cpSync(join(temporary, "node_modules"), nodeModulesDirectory, {
      recursive: true,
      verbatimSymlinks: true,
    });
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

export function ensureDependenciesInstalled(): void {
  const installKey = currentInstallKey();
  if (
    existsSync(commanderPackagePath) &&
    existsSync(installKeyPath) &&
    readFileSync(installKeyPath, "utf8").trim() === installKey
  ) {
    return;
  }

  install();
  if (!existsSync(commanderPackagePath)) {
    throw new Error(
      "bun install --frozen-lockfile completed without installing commander"
    );
  }

  writeFileSync(installKeyPath, `${installKey}\n`);

  // Start again as the watch-pr wrapper does, so no file in a project decides what runs.
  const restarted = Bun.spawnSync(
    [
      process.execPath,
      "--no-env-file",
      "--config=/dev/null",
      ...process.argv.slice(1),
    ],
    {
      // Its tsconfig.json stops Bun from using one above the plugin.
      cwd: join(scriptsDirectory, "watch-pr"),
      env: process.env,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    }
  );
  process.exit(restarted.exitCode ?? 1);
}
