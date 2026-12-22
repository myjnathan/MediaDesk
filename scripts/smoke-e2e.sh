#!/usr/bin/env bash
set -euo pipefail

if [ ! -f "dist/electron-vite/main/index.mjs" ]; then
  echo "ERROR: electron-vite bundle missing; run npm run build before the E2E smoke gate." >&2
  exit 1
fi

echo "Clean-slate studio: create, edit, side reading, recovery and settings"
node scripts/smoke-story.mjs
node scripts/smoke-side.mjs
node scripts/smoke-recovery.mjs
echo "Clean-slate workbench: 4 areas, persistent conversation, splitter, drawers and narrow layout"
node scripts/smoke-workbench.mjs
echo "Clean-slate sources: folders, Wiki, citation chips, identity isolation and revocation"
node scripts/smoke-library.mjs
echo "Clean-slate bilingual CN/X workspace, 3:4 video and local handoff gating"
node scripts/smoke-bilingual.mjs
echo "U05 clean-slate acceptance: library isolation, bilingual approval/handoff, tasks and delegates"
node scripts/smoke-u05-acceptance.mjs
echo "Clean-slate finder/works: ⌘K search, A07 identity scope, works shelf and optional screenshots"
node scripts/smoke-finder-works.mjs
