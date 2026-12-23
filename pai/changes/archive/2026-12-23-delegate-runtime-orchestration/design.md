# Design: HarnessRuntime drives real delegate steps

## Decision and alternatives

The first H4 slice moves queued step dispatch into `HarnessRuntime.run`. Keeping the legacy manual append loop and merely importing the class would not change ownership, so it is rejected. Replacing all recovery and checkpoint reconciliation at once would mix a scheduling migration with paid-call safety; those controls stay staged until runtime dispatch is proven.

The runtime remains independent of Electron and specific models. Production background delegates inject a host runner because the real research and model call still need host credentials. A later slice moves tool execution behind a production worker and explicit capability bridge. Until then no document may claim that host adaptation is already OS-sandboxed or that `HarnessRuntime` itself is the worker process.

## Runtime ownership and validation

Core `HarnessRuntimeOptions.workerEntry` is optional only when an explicit `runner` exists. The constructor rejects neither present with `HARNESS_WORKER_REQUIRED`; this fails closed before a session can report progress without any execution provider. With the default provider, a real worker entry is still normalized and validated for each call. With a custom provider, no dummy path is resolved or spawned.

`DelegateHarnessJournal` owns the shared async storage adapter and exposes `createRuntime(runner)`, so production uses the same storage object as the delegate journal. Core's per-storage active map therefore keeps concurrent run calls single-flight across runtime instances. The factory does not create a second log schema or a separate persistence layer.

## Dispatch and checkpoint transaction

`runBackgroundDelegate` first opens the stable delegate session through the existing reconciliation path. Completed steps and legacy `done` checkpoints produce projections without replaying the runner. Unknown or pending checkpoints still block automatic retry; explicit confirmation cancels the stale operation as before. When the session has queued work, the function calls `runtime.run(sessionId, {signal})` exactly once. Core persists `step.started` with an operation ID, chooses queued `research` then `draft`, catches adapter outcomes and persists completed or failed/unknown before returning the snapshot.

Inside the injected adapter, the step action maps to the existing delegate runner contract. It re-reads the delegate under the service accessors, validates the active account, starts the existing per-step billing checkpoint before invoking paid work, records `lastStep`, and passes the saved research checkpoint as `prior` to draft. Success resolves the checkpoint with the existing payload mapping and returns the normal result to core. Ordinary runner exceptions become unknown: the checkpoint is marked unknown and a `HarnessWorkerError` with unknown outcome is thrown so core also persists `step.unknown`. Pause, revoke and stop cancel or mark the checkpoint according to whether the paid outcome is known; quit remains unknown. Account switch and stale checkpoint results are explicit known failures. The checkpoint is settled before the adapter outcome reaches core, so a runtime persistence failure cannot erase billing uncertainty.

## Completion, projection and failure mapping

On a completed snapshot, the draft result is projected through the existing `applyResult` path before `host.complete` changes the delegate and drives the candidate outbox. This preserves crash recovery: if projection or completion writing fails, the completed Harness result remains the source for the next attempt.

On a blocked snapshot, the failed step's code/message is written through `host.stop`; unknown outcomes retain the duplicate-billing warning and known failures are reported directly. Pause/revoke/quit paths return without overwriting the service's already persisted state. Fatal errors before or around runtime dispatch follow the existing stop/error reporting path. Unknown or pending checkpoints are never replayed automatically by this adapter.

## Invariants and evidence

The following invariants are non-negotiable: a queued step cannot be marked started without core dispatch; an expensive call cannot begin without its checkpoint intent; an uncertain paid call cannot be automatically replayed; draft projection cannot disappear while both Harness and checkpoint records retain it; and the candidate alert remains exactly the existing outbox boundary.

The primary integration test uses the real production service and real `HarnessRuntime`, intercepts only the runtime's public `run` method to prove it was invoked with the derived session ID, and lets the original implementation execute against the real host runner adapter. That distinguishes actual orchestration from a copied event sequence or test-only mock. Existing tests for unknown retry, pause/resume, revoke, corrupt logs, quit race, completion write failure, notification acknowledgement, legacy checkpoint reuse, projection and lifecycle remain mandatory regression. A core test additionally proves custom host runner works without a worker entry and omitting both providers fails at construction.
