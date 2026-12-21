#!/usr/bin/env bash
set -euo pipefail

if [ ! -f "dist/electron-vite/main/index.mjs" ]; then
  echo "ERROR: electron-vite bundle missing; run npm run build before the E2E smoke gate." >&2
  exit 1
fi

echo "Production studio: create, edit, video, recovery, library, settings and extensions"
node scripts/smoke-story.mjs
node scripts/smoke-side.mjs
node scripts/smoke-recovery.mjs
echo "Unified workbench: 4 tabs, persistent conversation, modes, avatar and settings"
node scripts/smoke-workbench.mjs
echo "Authorized folders, progressive Wiki, picker and identity isolation"
node scripts/smoke-library.mjs
echo "Bilingual CN/X workspace, code video and simulated multi-target handoff"
node scripts/smoke-bilingual.mjs
echo "U05 independent acceptance: workbench, library isolation, bilingual copy/handoff and delegates"
node scripts/smoke-u05-acceptance.mjs
echo "Studio parity: ⌘K finder, A07 identity scope, unified works shelf and optional screenshots"
node scripts/smoke-finder-works.mjs
