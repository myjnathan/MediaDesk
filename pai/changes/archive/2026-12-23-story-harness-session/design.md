# Design: Story generation Harness session

## Run identity

- `StoryCheckpointStore` entries persist an optional `runId`; `beginOperation` creates one when missing and preserves it across attempts/cancelled/unknown/done entries. `saveSources` / `markUnknown` creation also assigns one. Success clears the entry, so the next generation allocates a new one.
- `storyHarnessSessionId(key, accountId, runId)` hashes the account, checkpoint fingerprint and runId into a 54-char `story-<sha256>` id. Old persisted entries without runId receive a fresh random one on next operation.

## Session lifecycle

- `beginStoryHarness(storage, key, accountId, explicitResume, runId)` only enables journaling for a complete async `StorageDriver`; partial read-only test doubles fall through to the pre-existing flow. Production and Memory/SQLite integration tests provide the full driver.
- Journal single step `bilingual` (action `story.bilingual`, read-only policy, no worker). Session goal stores only `故事生成 ` plus a 16-char key prefix; result stores only `{pages, posts}`.
- `StoryHarnessJournal.openForRun` normalizes any leftover running steps to `step.unknown` with `HARNESS_INTERRUPTED` and `unknown:true`. A blocked unknown/failed step is requeued only when `confirmRetry` is explicit OR the blocked step was a known failure (`unknown:false`). A known failure is therefore safe to retry on a fresh user submission; an unknown one is not.
- `storyTools` passes `confirmRetry` into the run context. `story-bilingual` obtains runId from the initial `beginOperation` and starts the Harness step before creatorTurn. If opening/starting the journal fails, it cancels that just-created checkpoint operation, clears `op`, and throws before external work.

## Outcome mapping and order

- Success: `checkpoints.clear(key)` first (sync), then `StoryHarnessRun.complete({pages, posts})`. Clearing first prevents a stale completed session blocking a retry if the subsequent append fails; if append fails the next generation allocates a new runId/session while the old log remains an orphan running record, never a duplicate paid call guarantee.
- Catch DISCARD: cancel the still-pending checkpoint operation (`cancelOperation(key, op.opId)`, idempotent if already cancelled) so a manual edit during generation never leaves a pending billing gate; journal fail `STORY_DISCARDED` unknown=false; returns existing discard error.
- Catch aborted: `checkpoints.cancelOperation(key, op.opId)` (idempotent), journal fail `STORY_CANCELLED` unknown=false.
- Catch other: same unknown predicate as before (`op && (modelInFlight || checkpoint pending)`); checkpoint markUnknown when true; journal fail `STORY_UNKNOWN`/`STORY_FAILED` with matching boolean. Errors from journal append surface (not swallowed); a pending Harness log failure is recovered conservatively on next open.
- Existing story plan, retrieval/model prompts and returns unchanged. No OS sandbox or cross-process log locking added; same-session concurrency remains bounded by existing `active` story guard and storage event lock.
