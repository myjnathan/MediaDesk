# Design: Harness/checkpoint recovery consistency

## Story success ordering

- `runBilingualStory` captures sources/notice if needed, awaits `harness.complete({pages,posts})`, then `checkpoints.clear(key)`, then returns success.
- A completion flush failure leaves the old checkpoint (`done` or pending revision) intact and runId unchanged; next automatic run opens the still-running persisted step, normalizes it to `step.unknown` (`HARNESS_INTERRUPTED`) and blocks before any model call. Existing `confirmRetry` remains the explicit gate; after success the completed log replaces unknown history and checkpoint clears.
- If the complete event persisted but the process died before `clear`, `StoryHarnessJournal.#open` checks the base id; if its snapshot is completed it tries deterministic ids from `runId:next:1` upward. A missing id is created, an existing non-completed id is reused; existing completed ids are skipped, up to 64 attempts. This avoids both repeat billing (a running/blocked next session remains gated by checkpoint/harness) and permanent lock from stale completed log.

## Background explicit resume

- `runBackgroundDelegate` opens the journal first (corrupt logs still fail before checkpoint changes) and only then reads the step checkpoint.
- If cached status is unknown/pending: non-explicit launch keeps existing behavior (pending -> markUnknown, stop); explicit resume cancels that exact cached operation as known (`cancelOperation(key, cached.opId)`) and proceeds. The already-requeued Harness step becomes started by `journal.start`; if the runner fails again it records a fresh blocked failure. No manual checkpoint clearing exists in the public API.
- If settlement fails, the runtime stops without starting the runner; this branch remains defensive rather than deleting unrelated checkpoint state.

## Verification

- Red baseline observed: public resume test `draftCalls=1` expected 2; completion failure test missing checkpoint; rotation test completed-session block.
- New tests use real Memory/SQLite drivers and injected only-once completion write failure; repro scripts confirm completion failure call count stays 2 until confirm and delegate public resume re-invokes draft (always-failing runner increments calls to 3 and stops again).
- Scope remains same-process storage, no OS sandbox or real-model/account acceptance.
