#!/usr/bin/env bash
set -euo pipefail

echo "[1/4] Running syntax, boundary & Anti-Slop checks..."
npm run lint

echo "[2/4] Running TypeScript typecheck..."
if [ -x "./node_modules/.bin/tsc" ]; then
  npm run typecheck
elif [ "${CI:-}" = "true" ]; then
  echo "ERROR: tsc not found in CI environment; run npm ci first." >&2
  exit 1
else
  echo "SKIP: node_modules/.bin/tsc missing locally (run npm install to enable)."
fi

echo "[3/5] Running tests..."
npm test

echo "[4/5] Building Electron and package bundles..."
if [ -d "./node_modules/esbuild" ]; then
  npm run build
elif [ "${CI:-}" = "true" ]; then
  echo "ERROR: esbuild not found in CI environment; run npm ci first." >&2
  exit 1
else
  echo "SKIP: node_modules/esbuild missing locally (run npm install to enable)."
fi

echo "[5/5] Scanning tracked files for accidental secrets..."
PEM_PREFIX="-----BEGIN "
SECRET_PATTERN="(${PEM_PREFIX}(RSA |OPENSSH |EC )?PRIVATE KEY|ghp_[A-Za-z0-9]{20,}|(^|[^A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ch_live_[A-Za-z0-9]{16,})"
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if git grep -nE "$SECRET_PATTERN" -- . ':!scripts/verify.sh' ':!.githooks/*' ':!.ai/specs/*' >/dev/null 2>&1; then
    echo "ERROR: Potential credential or API key detected in tracked files." >&2
    git grep -nE "$SECRET_PATTERN" -- . ':!scripts/verify.sh' ':!.githooks/*' ':!.ai/specs/*' >&2 || true
    exit 1
  fi
fi

echo "ALL VERIFY CHECKS PASSED."
