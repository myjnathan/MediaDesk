# Design: Idempotent draft projection recovery

## Helpers

- `savedDraftProjection(result)`: returns typed result iff object and either candidateTitle or candidateSummary typeof string. This accepts successful normal Harness draft result, returns undefined for `{reusedFromCheckpoint:true}` marker.
- `checkpointDraftProjection(cached)`: if cached done entry has `context` (draft title from `stepPayload`) or `notice` (summary), constructs `{candidateTitle?, candidateSummary?}`; absent stays undefined. `applyResult` trims title 120/summary 4000 and ignores empty.

## Recovery flow

- In `runBackgroundDelegate` step loop after cached unknown/pending gate:
  - If Harness step completed: for draft compute saved projection, or if undefined and cached done use checkpoint projection; call host.update applyResult then continue. Research simply continues as before.
  - If checkpoint done and Harness not completed: markReused as before; for draft compute checkpoint projection and applyResult before continue.
- This covers crash after journal.complete before record update, crash after markReused before update on next restart (completed marker lacks candidate so fallback done checkpoint), and blocked interrupted draft reuse. Update happens before moving next step/complete delegate, so notification sees backfilled title/summary.

## Limits and tests

- Two new tests use real service/checkpoint/Harness state: (1) both steps complete in journal, record lacks candidates → zero runner calls and candidates backfilled; (2) both checkpoints done, draft Harness unknown blocked → markReused reuses and backfills candidates. Red baseline candidates undefined.
- Candidate fields only from draft; no arbitrary record overwrite, no new API. Existing unknown/pending auto gate remains.
