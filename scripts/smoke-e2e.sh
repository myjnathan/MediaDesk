#!/usr/bin/env bash
set -euo pipefail
export MEDIADESK_DSH_OFFICIAL_NODE="$PWD/apps/desktop/resources/dsh/runtime/node/node_modules/node/bin/node"
export MEDIADESK_DSH_OFFICIAL_ENTRY="$PWD/apps/desktop/resources/dsh/runtime/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js"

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
echo "Tools follow-ups: MCP expand keeps its collapse control inside the scrolled drawer"
node scripts/smoke-tools-followups.mjs
echo "Works formats: current mixed and gallery compositions expose distinct icon, short label and exact accessible name"
node scripts/smoke-works-formats.mjs
echo "Search relevance: loopback wiki HTTP injection verifies relevant sources and the no-result gap in real Electron"
node scripts/smoke-search-relevance.mjs
echo "Model hydration: loading, ready and avatar status stay truthful before/after config return"
node scripts/smoke-model-hydration.mjs
echo "Official DSH business flow: candidate field adoption, create r1 draft, confirmation shape and audit"
node scripts/smoke-dsh-chat.mjs
echo "Official DSH visual chat: semantic drawing fields become displayed PNG covers; Markdown/GFM/code render; unsafe HTML is blocked; tool errors stay readable"
node scripts/smoke-dsh-visual-chat.mjs
