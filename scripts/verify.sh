#!/usr/bin/env bash
set -euo pipefail

echo "[1/8] Validating .ai/features.json & LOC ratchet..."
python3 - <<'PY'
import json, os, sys
from pathlib import Path

features_file = Path(".ai/features.json")
if features_file.is_file():
    data = json.loads(features_file.read_text(encoding="utf-8"))
    features = data.get("features")
    assert isinstance(features, list) and features, ".ai/features.json must have non-empty features list"
    ids = set()
    for item in features:
        fid = item.get("id")
        assert isinstance(fid, str) and fid and fid not in ids, f"Invalid/duplicate feature id: {fid}"
        ids.add(fid)
        assert isinstance(item.get("passes"), bool), f"{fid} missing boolean passes"
    for item in features:
        for dep in item.get("depends_on", []):
            assert dep in ids, f"{item['id']} references unknown dependency {dep}"

baseline = {}
baseline_file = Path(".ai/loc-baseline.json")
if baseline_file.is_file():
    baseline = json.loads(baseline_file.read_text(encoding="utf-8")).get("ratchet_caps", {})

skip = {".git", "node_modules", "dist", "release", "build", "target", ".venv", "venv", "vendor", "__pycache__", ".ai"}
exts = {".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".java", ".rs"}
violations = []
for root, dirs, files in os.walk("."):
    dirs[:] = [d for d in dirs if d not in skip and not d.startswith(".")]
    for name in sorted(files):
        p = Path(root) / name
        if p.suffix not in exts:
            continue
        rel = p.relative_to(".").as_posix()
        if rel.startswith("tests/fixtures/"):
            continue
        lines = len(p.read_text(encoding="utf-8", errors="ignore").splitlines())
        lower = rel.lower()
        is_test = "/test" in lower or lower.startswith("tests/") or ".test." in lower or ".spec." in lower
        limit = 500 if is_test else 400
        cap = baseline.get(rel, limit)
        if lines > cap:
            violations.append(f"{rel}: {lines} lines > cap {cap} (target <= {limit})")

if violations:
    print("ERROR: File size ratchet exceeded (split oversized files, never grow legacy debt):", file=sys.stderr)
    for v in violations:
        print(f"  - {v}", file=sys.stderr)
    sys.exit(1)
PY

echo "[2/8] Running syntax, oxlint architectural & boundary checks..."
npm run lint

echo "[3/8] Scanning dead exports & stale error codes..."
npm run lint:dead
node scripts/check-error-codes.mjs

echo "[4/8] Running TypeScript typecheck..."
if [ -x "./node_modules/.bin/tsc" ]; then
  npm run typecheck
elif [ "${CI:-}" = "true" ]; then
  echo "ERROR: tsc not found in CI environment; run npm ci first." >&2
  exit 1
else
  echo "SKIP: node_modules/.bin/tsc missing locally (run npm install to enable)."
fi

echo "[5/8] Running tests..."
npm test

echo "[6/8] Building Electron..."
if [ -d "./node_modules/electron-vite" ]; then
  npm run build
elif [ "${CI:-}" = "true" ]; then
  echo "ERROR: electron-vite not found in CI environment; run npm ci first." >&2
  exit 1
else
  echo "SKIP: node_modules/electron-vite missing locally (run npm install to enable)."
fi

echo "[7/8] Running Playwright Electron E2E smoke..."
if [ -d "./node_modules/playwright-core" ] && [ -d "./node_modules/electron" ]; then
  bash scripts/smoke-e2e.sh
elif [ "${CI:-}" = "true" ]; then
  echo "ERROR: playwright-core/electron missing in CI environment; run npm ci first." >&2
  exit 1
else
  echo "SKIP: playwright-core/electron missing locally (run npm install to enable)."
fi

echo "[8/8] Scanning tracked files for accidental secrets & control characters..."
PEM_PREFIX="-----BEGIN "
SECRET_PATTERN="(${PEM_PREFIX}(RSA |OPENSSH |EC )?PRIVATE KEY|ghp_[A-Za-z0-9]{20,}|(^|[^A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ch_live_[A-Za-z0-9]{16,})"
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if git grep -nE "$SECRET_PATTERN" -- . ':!scripts/verify.sh' ':!.githooks/*' ':!.ai/specs/*' ':!.ai/PROJECT.md' >/dev/null 2>&1; then
    echo "ERROR: Potential credential or API key detected in tracked files." >&2
    git grep -nE "$SECRET_PATTERN" -- . ':!scripts/verify.sh' ':!.githooks/*' ':!.ai/specs/*' ':!.ai/PROJECT.md' >&2 || true
    exit 1
  fi
fi

python3 - <<'PY'
import subprocess
import sys
from pathlib import Path

exts = {
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".java", ".rs",
    ".css", ".json", ".md", ".sh", ".html", ".yml", ".yaml",
}
try:
    raw_tracked = subprocess.run(
        ["git", "ls-files", "-z"], check=True, capture_output=True
    ).stdout.split(b"\0")
except Exception:
    raw_tracked = []
offenders = []
for raw in raw_tracked:
    if not raw:
        continue
    p = Path(raw.decode("utf-8", "surrogateescape"))
    if p.suffix.lower() not in exts or not p.is_file():
        continue
    if p.as_posix().startswith("tests/fixtures/"):
        continue
    try:
        if b"\x00" in p.read_bytes():
            offenders.append(p.as_posix())
    except OSError:
        continue
if offenders:
    print("ERROR: NUL control byte found in tracked text source files:", file=sys.stderr)
    for name in offenders:
        print(f"  - {name}", file=sys.stderr)
    sys.exit(1)
PY

echo "ALL VERIFY CHECKS PASSED."
