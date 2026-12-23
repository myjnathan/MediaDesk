# Design: Persisted alert outbox and delivery acknowledgement

## State

- Persisted `BackgroundDelegate.alertPending?: boolean`; parser accepts boolean. Existing records lacking field unchanged.
- `DelegateAlert.id = background-delegate:<delegateId>`, stable across retries/launches.
- In-memory `#alertsInFlight` prevents same-service reentrant delivery.

## Complete / launch / cancel

- `#complete`: under lock mark completed/backfill already handled; if candidateAlerts && no alertedAt set alertPending true; save. Then invoke `#deliverAlert` if pending. Never pre-writes alertedAt.
- `#deliverAlert`: initial guarded snapshot + account sanity; then final `#lock.run`: re-read same record, validate account/status completed/candidateAlerts/alertPending/absent alertedAt and current account; call/await notify while holding lock; only after resolve write alertedAt, delete pending, updatedAt, save. Notify rejection keeps pending and reports via onError.
- Holding service lock across adapter call linearizes with mute/revoke/identity transitions. Whichever commits first wins: pending cleared/status not completed -> final validation suppresses; notification already invoked -> mute waits and marks record appropriately.
- Save failure after notify restores previous three record fields before rethrow/onError; persisted bytes remain pending. Retry carries same stable ID.
- `resumeOnLaunch` starts active runs and concurrently invokes pending delivery for completed+enabled+pending+unnotified records. Mute false clears pending; revoke clears pending after status transition; already delivered unaffected.

## Adapter and limits

- Production electron-shell notify receives alert id, clears/throws unsupported outside test, dedupes in-process shown IDs bounded 256. It is synchronous and must not call back this service; a reentrant adapter would deadlock on the delivery lock. It is not durable cross-process inbox and cannot roll back an OS notification already shown. Stable ID allows an external notification service to deduplicate.
- Tests: provider error leaves pending and next launch delivers once/no runner; concurrent call4 account gate while queued mute clears pending -> zero notify; forced ack save error rolls back memory/disk pending and retry same ID is deduped by adapter, notifyCalls2/delivered1.
