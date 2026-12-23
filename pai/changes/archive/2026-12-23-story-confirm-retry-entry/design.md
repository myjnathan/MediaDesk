# Design: Explicit story retry confirmation

## Structured error contract

- `IpcErrorCode` adds `CONFIRM_RETRY_REQUIRED` (with default English IPC map and Chinese renderer label).
- `storyTools`: the existing unknown/pending checkpoint precheck returns `CONFIRM_RETRY_REQUIRED` instead of generic `EDIT_FAILED`. Catch returns the same code when `!signal.aborted` and either `HarnessError.code === "HARNESS_SESSION_BLOCKED"` or `checkpoints.peek(key)?.status === "unknown"`; blocked-session errors keep their recoverable message, known layout/search/auth failures stay `EDIT_FAILED`.
- Completion flush failure: `story-bilingual` wraps `harness.complete`; on rejection it marks the current checkpoint operation unknown before throwing `Error("completion")`, mapped to a clear unpersisted-completion message. The outer catch no longer misclassifies it as known; renderer receives `CONFIRM_RETRY_REQUIRED`, and automatic retry stays blocked until checked confirmation.
- The 64-completed-generation rotation limit uses distinct `HARNESS_SESSION_HISTORY_LIMIT`, so `storyTools` maps it to known `EDIT_FAILED` rather than offering a confirmation retry that cannot succeed.
- Existing message text remains so current tests and user explanations keep billing/idempotency context.

## Renderer state and actions

- `AppState`: `storyRetry: { goal, message, localText? } | null`, `storyRetryConfirmed: boolean`; initial/new chat/identity reset clear both. `localText` is an immutable snapshot of the original attached-ref text and retry uses it instead of current `attachedRefs`, so changing/removing refs cannot alter the confirmed target.
- `runStory(input, confirmRetry, appendUser)` centralizes story call/save flow: fresh send defaults `confirmRetry:false`, appends one user bubble; confirmed retry reuses stored goal, sets `statusText` to an explicit retry message, omits `confirmRetry` when false and sends `confirmRetry:true` only when requested, does not append another user bubble.
- `IpcCallError` exported; catch checks `code === "CONFIRM_RETRY_REQUIRED"`. Only that code stores pending goal/message and resets confirmation to false; other failures clear pending so ordinary validation errors never show the safety control.
- `setStoryRetryConfirmed` only updates while pending. `retryStoryGeneration` no-ops without pending, checked acknowledgment, or while busy.
- Success saves edition, clears error/pending/confirmed, stores new work and refreshes list. Retry failure with confirm-required updates pending message; known failure clears it.

## UI and accessibility

- `ConversationPane` renders a visible `.reply` group after chat rows only when `storyRetry` exists and current `error` matches its message and not busy.
- Checkbox label: `我已核对模型用量，允许重试原目标与所附资料`; button `确认重试` disabled until checked. No new CSS or inline styles; reuses `.reply`, `.task-check`, `.chips`, `.soft`.
- Screenshot after blocked retry should show error + unchecked disabled button; after check shows button enabled; after confirm shows completed work, original still present.

## Verification and limits

- L1 `story-confirm-retry.test.ts` with mocked IPC: attachment A snapshot survives switching attachedRefs to B; no call before check/click; exact retry payload `{op,goal,confirmRetry:true,attachment:{localText:"原资料 A"}}`; no duplicate user bubble; success clears/saves; known failure no pending; normal payload omits confirm; new chat/reset clears. `story-harness.test.ts` also proves completion flush failure and resolved-checkpoint/running-session crash window both surface `CONFIRM_RETRY_REQUIRED` with zero automatic extra model calls.
- L2 `smoke-recovery.mjs` real Electron SIGKILL + loopback LLM fixture: precheck blocks model calls, disabled checkbox->check->click->new request/new saved work/original revision unchanged.
- Scope: local loopback model fixture only; no real provider/account or platform publication validation.
