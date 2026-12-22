#!/usr/bin/env bash
set -euo pipefail

if [ ! -f "dist/electron-vite/main/index.mjs" ]; then
  echo "ERROR: electron-vite bundle missing; run npm run build before the E2E smoke gate." >&2
  exit 1
fi

echo "Clean-slate studio: create, edit, side reading, settings/tools, narrow layout, recovery"
node scripts/smoke-story.mjs
echo "Clean-slate sources: folders, Wiki, citation chips, identity isolation and revocation"
node scripts/smoke-library.mjs
echo "Clean-slate bilingual CN/X workspace, 3:4 video and local handoff gating"
node scripts/smoke-bilingual.mjs
echo "SIGKILL mid-generation recovery and duplicate paid-call guard"
node scripts/smoke-recovery.mjs
echo "Flow continuity: API back/Esc, library cite/revoke, mode reset, delivery gating, X approval, login return, list refresh, modal/toast/identity isolation"
node scripts/smoke-continuity.mjs
