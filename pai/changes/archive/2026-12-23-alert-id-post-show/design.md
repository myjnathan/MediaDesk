# Design: Post-show dedupe and atomic revoke

- `createDesktopNotifier`: closure `shown Set<string>`. Check disabled first; probe supported and throw before consuming id; existing id returns before show; call show; only after successful return add id and trim oldest. Synchronous constructor/show throw bubbles and ID stays unused so service pending can retry.
- Electron main wires `disabled:test`, `supported:()=>Notification.isSupported()`, `show:(t,b)=>new Notification({title:t,body:b}).show()`. Service passes delegate alert id; scheduler remains without id.
- Revoke mutate performs state transition and pending removal under existing service lock and single `#transition` save; abort remains after persisted outcome. No second lock/write, returned clone matches store.
- Tests first red: notifier fake throws first show then retries -> shown []; revoke returned alertPending true -> after fix [] / undefined. Adapter unsupported then supported displays once, disabled probes/shows zero.
