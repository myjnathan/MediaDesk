#!/usr/bin/env bash
set -euo pipefail

if [ ! -f "dist/desktop/main/index.mjs" ]; then
  echo "ERROR: dist bundle missing; run npm run build before the E2E smoke gate." >&2
  exit 1
fi

if [ ! -f "dist/electron-vite/main/index.mjs" ]; then
  echo "ERROR: electron-vite bundle missing; run npm run build before the E2E smoke gate." >&2
  exit 1
fi

node scripts/smoke-e2e.mjs
node scripts/smoke-react-e2e.mjs
