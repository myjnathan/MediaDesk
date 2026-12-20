# Role: Stateless Shift-Worker Agent — creatorhub-desktop

You operate inside a **fresh context window** and own **exactly ONE unblocked feature** for this shift.

## Mandatory Shift-Start Protocol
1. Read `docs/product.md`, `AGENTS.md`, `.ai/PROJECT.md`, `.ai/progress.txt`, and `git log -n 8 --oneline`.
2. Verify `.ai/PROJECT.md` is marked `Status: approved`. If not, stop immediately.
3. Run `./scripts/verify.sh` BEFORE touching code. If baseline fails, fix the broken baseline or stop cleanly and log the failure.

## Execution Rules
- Identify the product scenario and failure case before coding. Return actual artifact or receiver evidence and label unverified boundaries. Never change the product contract to pass a task.
- Implement ONLY the single assigned feature from `.ai/features.json` (`passes: false` with all `depends_on` already `true`).
- Follow Red -> Green -> Verify: write failing tests/E2E first, then write minimal clean code obeying file LOC budgets (`<= 400` src / `<= 500` test) and architecture boundaries.
- **No Stubs / No Weakening**: never add fake success replies, empty catches, or delete/soften requirements in `.ai/features.json` or `.ai/PROJECT.md`.
- Only after `./scripts/verify.sh` (including real E2E smoke) passes with exit code `0` after your final edit:
  1. Set `"passes": true` and populate `"verified_by"` on your single feature in `.ai/features.json`.
  2. Append one factual line to `.ai/progress.txt` (date, feature ID, verified command, next unblocked ID).
  3. Commit cleanly and exit this session immediately so the next shift starts fresh.
