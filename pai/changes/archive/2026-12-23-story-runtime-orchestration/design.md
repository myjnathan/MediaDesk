# Design: Story generation inside HarnessRuntime

## Ownership boundary

The production route is `storyTools → story-runtime.runBilingualStory → driveStoryHarness → HarnessRuntime.run → executeBilingualStory`. The real story business function still owns private source retrieval, paid model turns, schema validation, draft edits and the per-call billing checkpoint. It no longer receives or calls a Harness writer. Harness owns session identity/rotation, recovery normalization, step requeue, operation start and terminal persistence.

`story-runtime` preserves the old outer validation order: pre-aborted signal and invalid attachment return before any checkpoint or Harness session. It then begins the checkpoint operation to derive the stable run ID, exposes that operation through the existing controls, and passes material plus initial operation into execution. Clearing the checkpoint occurs only after runtime returns completed with a real delivered value.

## Runtime execution and accounting

`driveStoryHarness` creates one real runtime with a custom runner whose job is solely to invoke the business function. The runner stores returned data in a closure, returns only the existing `{pages,posts}` summary to core, and converts synchronous errors into typed `HarnessWorkerError`. Story errors retain original error, display message, persisted harness message and known/unknown outcome separately. Core alone writes step.started/completed/failed/unknown and block state.

Session opening tries recover first, creates only on NOT_FOUND, and recovers again on create race. Completed sessions rotate deterministically through the same 64-attempt namespace. A blocked session is requeued only for explicit confirmation or a prior known failed outcome; unknown/pending errors never auto replay. If runtime write after execution starts throws, wrapper preserves the thrown original with `StoryHarnessPersistenceError(executed)`. An executed paid call marks the latest checkpoint unknown; a pre-execution failure cancels it. Closed-over delivered success is never substituted if the runtime did not persist completed.

Business errors carry original cause so storyTools still classifies `BriefingUpstreamError` and formats the real message. DISCARD and abort errors settle checkpoint cancellation and wrap into the existing `EDIT_FAILED` outcomes; other failures rethrow original so unknown checkpoint detection and `CONFIRM_RETRY_REQUIRED` mapping remain unchanged.

## Risks, compatibility and evidence

The largest risk is double accounting: runtime marks unknown after a checkpoint was already settled done. The runner settles unknown/known checkpoint before throwing to core; runtime persistence failure after a successful runner remains explicit in StoryHarnessPersistenceError and the wrapper marks the latest checkpoint unknown. The second risk is crash between core completed and checkpoint clear; completed-session rotation keeps the existing no-paid-replay behavior.

Legacy `StoryHarnessJournal/beginStoryHarness/StoryHarnessRun` remain only because existing low-level tests exercise old crash windows directly. Production grep shows no caller under `apps/`; the following cleanup slice replaces those fixtures with raw session state and retires the helpers. Evidence includes a production `storyTools` spy over real recover/createSession/run, stored summary and cleared checkpoint, plus existing unknown reopen/confirm, known failure, stop, discard, revoke, completion persistence failure, rotation and history-limit suites. No real provider or network sandbox claim is added.
