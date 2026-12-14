import { ensureDependenciesInstalled } from "../bootstrap.ts";

ensureDependenciesInstalled();
const { main } = await import("./cli.ts");
// The wrapper starts Bun outside the caller's folder. gh and git run in it.
const cwd = process.env.WATCH_PR_CWD ?? ".";
delete process.env.WATCH_PR_CWD;
try {
  process.chdir(cwd);
} catch {
  console.error(`watch-pr: the current folder is gone${cwd ? `: ${cwd}` : ""}`);
  process.exit(1);
}
process.env.PWD = cwd;
process.exitCode = await main(process.argv.slice(2));
