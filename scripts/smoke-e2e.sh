#!/usr/bin/env bash
set -euo pipefail

if [ ! -f "dist/electron-vite/main/index.mjs" ]; then
  echo "ERROR: electron-vite bundle missing; run npm run build before the E2E smoke gate." >&2
  exit 1
fi

if command -v timeout >/dev/null 2>&1; then
  timeout --kill-after=15 1200 node scripts/smoke-react-e2e.mjs
else
  node scripts/smoke-react-e2e.mjs
fi
