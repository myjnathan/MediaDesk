# Design: Reconcile reused done checkpoint after Harness interruption

## Failure

- `openForRun` converts leftover `running` steps to `step.unknown`; fold sets session blocked.
- `runBackgroundDelegate` sees `peekWithoutExpiry(key)?.status === "done"`, skips cached unknown/pending guard, finds Harness step not completed, then calls `markReused`. Existing implementation appends `step.started`, which fold rejects unless session running and step queued, so outer catch stops delegate with "session is not running" (or equivalent) without calling runner. Saved checkpoint result is lost from automatic path though no paid model result is uncertain.

## Fix

- In `markReused`, read current snapshot. Only when `status==="blocked"` and matching step is `unknown` or `failed`, append `step.requeued` to return to running/queued; then append `step.started` with deterministic `sync-<step>-<uuid>` op and `step.completed` with `{ reusedFromCheckpoint: true }`.
- Safety: callers invoke markReused only after `cached?.status === "done"`, never unknown/pending. Thus automatic requeue here is reconciliation of an already persisted result, not permission to replay a paid call. Unknown/pending still stops on restart and explicit resume semantics unchanged.
- Legacy completed checkpoint (session running/queued) skips requeue branch and emits original started/completed events. Completed session step exits before markReused.

## Tests and limits

- New test creates active delegate, resolves research checkpoint done, creates Harness session and appends only research step.started; resumeOnLaunch asserts only draft runner invoked with prior context and final two completed steps + reused result. Red before fix calls=[].
- Existing background harness tests cover unknown restart block, explicit resume requests, pause known cancel, corrupt journal, stop-during-commit unknown. No core contract/RPC/worker change. Real cross-process crash remains represented by persisted intermediate state; no claim of OS sandbox for delegate runner.
