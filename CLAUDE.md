# Claude Code Project Rules

@AGENTS.md
@docs/product.md

## Stateless Shift-Worker Protocol
1. **Fresh Context Per Item**: Work inside an isolated git worktree (`pai-wt new <feature-id>`) and implement strictly ONE unblocked `"passes": false` entry from `.ai/features.json` per shift.
2. **Shift-Start Routine**: Read `.ai/PROJECT.md` (`Status: approved`), `.ai/progress.txt`, and `git log -n 8 --oneline`; run `./scripts/verify.sh` first to confirm baseline health.
3. **Real Verification Only**: Never delete or weaken entries in `.ai/PROJECT.md` or `.ai/features.json`; only set `"passes": true` after `./scripts/verify.sh` passes cleanly after your final edit.
4. **Architectural GC**: Never grow files listed in `.ai/loc-baseline.json`; prefer clean splits into cohesive domain modules.
