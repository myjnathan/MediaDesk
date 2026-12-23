# Design: Read-only Harness status in task UI

## Data path and truth

The UI does not infer runtime status from business delegate status. `DelegateHarnessJournal.observe` loads the persisted Harness session through the core reader and returns only status, step title/status/attempts and unknown flag. A missing log is null. A corrupt/unreadable log becomes an error code such as HARNESS_CORRUPT_LOG without exposing raw error messages or changing bytes. `listObserved` attaches this projection to clones; direct `list()` callers and persistence formats remain unchanged.

Electron's `delegate-list` and all mutation responses use observed rows so the task page refreshes after actions. The renderer maps statuses to Chinese labels and renders one compact secondary line. While a delegate is active or its Harness status is running, a one-second poll refreshes the list; unobservable polls keep the last view instead of replacing it. Other states stop polling.

This slice provides observation only. Existing pause/resume/revoke remain business controls backed by checkpoint/runtime safeguards; no raw Harness control is invented. Tests drive a gated real runner to observe running research/queued draft and completed steps, plus corrupt logs. Actual Electron UI smoke remains part of the full verify run.
