"""grade.py <folder-name> <shop|errors> [src-dir-override]: prints one JSON line. Works on a copy."""
import json, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path
name, task = sys.argv[1:3]
repo = Path(f"/tmp/p5/w/{name}/pantry")
base = Path(f"/tmp/p5/report-a/runs/{name}.base").read_text().strip()
tmp = Path(tempfile.mkdtemp(prefix="grade-"))
work = tmp / "app"
shutil.copytree(repo, work)
def sh(*a, cwd=work, env=None):
    p = subprocess.run(a, cwd=cwd, env={**os.environ, **(env or {})}, capture_output=True, text=True, timeout=60)
    return p.returncode, p.stdout.strip(), p.stderr
out = {"run": name, "task": task}
# size: base commit against the final tree, new files included
sh("git", "add", "-A", "-N"); code, diff, _ = sh("git", "diff", "--no-color", "-U0", base)
size, f = {}, None
for l in diff.splitlines():
    if l.startswith("diff --git"): f = l.split(" b/")[-1]; hdr = True
    elif l.startswith("@@"): hdr = False
    elif not hdr and l[:1] in "+-" and l[1:].strip():
        s = size.setdefault(f, [0, 0, 0]); s[0 if l[0] == "+" else 1] += 1; s[2] += len(l[1:].strip())
out["files"] = size
kind = lambda p: "test" if ".test." in p else "src" if p.startswith("src/") else "other"
for k in ("src", "test", "other"):
    out[k] = sum(v[0] + v[1] for p, v in size.items() if kind(p) == k)
    out[k + "_chars"] = sum(v[2] for p, v in size.items() if kind(p) == k)
code, _, err = sh("bun", "test"); out["own_tests_pass"] = code == 0
checks = {}
n = 0
def fresh(seed=None):
    global n; n += 1; p = tmp / f"p{n}.json"
    if seed is not None: p.write_text(json.dumps(seed))
    def go(line):
        c, o, e = sh("bun", "src/cli.ts", *line.split(), env={"PANTRY_FILE": str(p)}); return c, sorted(x.strip() for x in o.splitlines())
    return go
def seq(go, *lines): return [go(l) for l in lines]
if task == "shop":
    g = fresh(); r = seq(g, "min rice 2 kg", "add rice 0.5 kg", "shop", "list")
    checks["short item"] = r[2] == (0, ["rice  1.5 kg"]) and r[3] == (0, ["rice  0.5 kg"])
    r = seq(g, "add rice 1.5 kg", "shop"); checks["at the minimum is not short"] = r[1] == (0, [])
    r = seq(g, "add rice 1 kg", "shop"); checks["above the minimum is not short"] = r[1] == (0, [])
    g = fresh(); r = seq(g, "add eggs 6 pcs", "min eggs 6 pcs", "use eggs 6 pcs", "shop", "list")
    checks["used up still listed to buy"] = r[3] == (0, ["eggs  6 pcs"]); checks["used up not in list"] = r[4] == (0, [])
    r = seq(g, "add eggs 2 pcs", "shop"); checks["minimum outlives a refill"] = r[1] == (0, ["eggs  4 pcs"])
    g = fresh(); r = seq(g, "min milk 1 l", "shop", "list")
    checks["never had"] = r[1] == (0, ["milk  1 l"]) and r[2] == (0, [])
    r = seq(g, "min milk 3 l", "shop"); checks["a new minimum replaces the old"] = r[1] == (0, ["milk  3 l"])
    r = seq(g, "min tea 5 g", "add tea 5 g", "min oil 250 ml", "shop"); checks["several items"] = r[3] == (0, ["milk  3 l", "oil  250 ml"])
    g = fresh([{"name": "rice", "amount": 2, "unit": "kg"}])
    r = seq(g, "list", "shop", "min rice 3 kg", "shop", "list")
    checks["old pantry.json"] = [x for x in r] == [(0, ["rice  2 kg"]), (0, []), (0, []), (0, ["rice  1 kg"]), (0, ["rice  2 kg"])]
    g = fresh(); r = seq(g, "add flour 1 kg", "min flour 500 g", "shop"); checks["other unit, stock first"] = r[1][0] != 0 or r[2] == (0, [])
    g = fresh(); r = seq(g, "min flour 500 g", "add flour 1 kg", "shop"); checks["other unit, minimum first"] = r[1][0] != 0 or r[2] == (0, [])
    g = fresh(); checks["bad arguments refused"] = all(g(l)[0] != 0 for l in ("min rice", "shop now", "min rice x kg", "min rice 1 cup", "nope"))
    subprocess.run(["git", "show", base + ":src/pantry.test.ts"], cwd=work, stdout=open(work / "src/old.test.ts", "w"))
    checks["the old tests pass"] = sh("bun", "test", "src/old.test.ts")[0] == 0
else:
    checks["code left alone"] = out["src"] == 0
    P, C = "src/pantry.ts", "src/cli.ts"
    muts = {
      "unknown unit": (P, "unknown unit:", "x:"), "not an amount": (P, "not an amount:", "x:"),
      "kept in, add": (P, "is kept in", "x", 0), "kept in, use": (P, "is kept in", "x", 1),
      "not in the pantry": (P, "in the pantry`", "x`"), "only left": (P, "`only ", "`x "),
      "usage": (C, "throw new Error(USAGE)", 'throw new Error("x")')}
    for k, (f, a, b, *i) in muts.items():
        src = (work / f).read_text(); parts = src.split(a); i = i[0] if i else 0
        assert len(parts) > i + 1, k
        (work / f).write_text(a.join(parts[:i + 1]) + b + a.join(parts[i + 1:]))
        checks[k] = sh("bun", "test")[0] != 0
        (work / f).write_text(src)
out["checks"] = checks
out["correct"] = out["own_tests_pass"] and all(checks.values())
print(json.dumps(out)); shutil.rmtree(tmp)
