#!/usr/bin/env python3
"""Publish ~/workspace/empire-battle to hayneian000/battles-of-empires main
in one commit via GitHub git-data API through bin/ghp (PAT surrogate)."""
import sys
sys.exit("publish.py is retired: it replaces everything on main with a local "
         "copy and can erase merged work. Open a PR into staging (AGENTS.md).")

import base64, json, pathlib, subprocess, sys, tempfile
ROOT = pathlib.Path.home() / "workspace/empire-battle"
GHP = str(pathlib.Path.home() / "workspace/custom-connectors/custom.legacy-github-pat/bin/ghp")
REPO = "hayneian000/battles-of-empires"
MSG = sys.argv[1] if len(sys.argv) > 1 else "Update Battles of Empires"
INCLUDE = ["README.md","index.html","package.json","package-lock.json","tsconfig.json",
           "vite.config.ts",".gitignore",".github/workflows/pages.yml"]
# Glob, never a hand-maintained file list (code-split scope 3.9): new
# domain files under src/** ship without a publish-list edit.
for pattern in ["src/**/*", "docs/**/*", "scripts/**/*", "tests/**/*"]:
    for f in sorted(ROOT.glob(pattern)):
        rel = str(f.relative_to(ROOT))
        if f.is_file() and rel not in INCLUDE and "qa/screenshots" not in rel and "qa/videos" not in rel and f.suffix not in (".log", ".webm"):
            INCLUDE.append(rel)
print(f"{len(INCLUDE)} files")
def api(method, path, body=None, fatal=True):
    cmd = [GHP, "api", method, path]
    if body is not None:
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as tf:
            json.dump(body, tf); cmd += ["--input", tf.name]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    if out.returncode != 0:
        print("API FAIL", method, path, out.stdout[:500], out.stderr[:300])
        if fatal: sys.exit(1)
        return None
    return json.loads(out.stdout) if out.stdout.strip() else {}
ref = api("GET", f"/repos/{REPO}/git/ref/heads/main", fatal=False)
parents = [ref["object"]["sha"]] if ref else []
print("existing main", parents[0][:12] if parents else "none")
tree_items = []
for rel in INCLUDE:
    data = (ROOT/rel).read_bytes()
    blob = api("POST", f"/repos/{REPO}/git/blobs",
               {"content": base64.b64encode(data).decode(), "encoding": "base64"})
    tree_items.append({"path": rel, "mode": "100644", "type": "blob", "sha": blob["sha"]})
tree = api("POST", f"/repos/{REPO}/git/trees", {"tree": tree_items})
commit = api("POST", f"/repos/{REPO}/git/commits",
             {"message": MSG, "tree": tree["sha"], "parents": parents})
print("commit", commit["sha"])
if parents:
    api("PATCH", f"/repos/{REPO}/git/refs/heads/main", {"sha": commit["sha"], "force": False})
else:
    api("POST", f"/repos/{REPO}/git/refs", {"ref": "refs/heads/main", "sha": commit["sha"]})
print("main updated to", commit["sha"])
