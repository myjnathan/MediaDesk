# Design: Runtime-owned delegate recovery and requeue

## Single state-machine writer

The first slice still allowed `DelegateHarnessJournal.start/complete/fail/markReused` alongside `runtime.run`, leaving two writers for one log schema. This slice removes those methods from production code. `DelegateHarnessJournal` becomes an identity/storage adapter: `createRuntime(runner)` and `openForRuntime(runtime, delegate)`.

Opening first asks `runtime.recover(id)`. Missing session falls through to `runtime.createSession` with stable ID, goal, account, ordered research/draft steps and read-only sandbox rooted at current workspace. If concurrent creation reports `HARNESS_SESSION_EXISTS`, recover reloads the winner. A corrupt persisted log is not converted into missing: both recover and create surface the corruption, preserving bytes and preventing runner calls.

## Recovery and verified checkpoint reuse

Runtime recover turns any leftover running step into unknown/HARNESS_INTERRUPTED and blocks. `runBackgroundDelegate` reads only runtime snapshots. Before dispatch it still enforces the paid-call checkpoint gate:

- unknown/pending without explicit confirmation stops the delegate and never requeues;
- explicit confirmation cancels the old checkpoint only when its operation identity matches, then a blocked runtime step is requeued through `runtime.requeueStep(...,{confirm:true})`;
- a cached done checkpoint is trusted proof that the paid outcome exists. If its runtime step is blocked unknown/failed (including a crash before old manual markReused), runtime requeues that exact step. The injected adapter sees done and returns `{reusedFromCheckpoint:true}` immediately, so runtime records started/completed without invoking the real research or model runner. Draft projection falls back to checkpoint context/notice at both completed-step preprocessing and final completion.

Completed steps only supply projection and continue; they never get requeued. Only the selected blocked or cached-done step is reconciled. A session that is paused/cancelled or cannot be reconciled stops with the existing message rather than fabricating progress.

## Adapter and tests

The adapter remains the only owner of real host runner invocation and billing checkpoint begin/resolve/unknown/cancel. Runtime owns all Harness event persistence: session creation, unknown on recovery, requeue, started/result or failure. The production service is exercised with prototype spies wrapping real methods: fresh creation calls recover then createSession then run; unknown restart calls recover but no requeue and stays stopped; explicit resume calls requeueStep for draft once and completes. Existing boundary fixtures create raw sessions with `HarnessSession` directly to represent pre-upgrade corruption/crash states, not production writer paths.

Holding explicit requeue and done reuse under the same runtime lock preserves same-process single-flight and error semantics. Cross-process locks and actual worker/network isolation remain later work, as does migrating story generation off its journal wrapper.
