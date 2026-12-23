# Design: Completion write rollback

- Prior to mutating active→completed, capture prior fields `{status,updatedAt,lastError,alertPending}`.
- On save rejection restore fields; throw original error so completion does not proceed to delivery.
- Runtime catch sees no current Harness operation, calls stop; record is active again so stop persists stopped + reason. Persisted prior successful step updates and checkpoints remain.
- On next service launch resumeOnLaunch resumes stopped; completed Harness/checkpoint reuse returns projection without runner calls, then complete succeeds/persists pending and delivers once with stable id.
- Test wrapper fails only first write whose serialized values include status completed, lets subsequent stop/complete writes pass. Red actual completed vs expected stopped; green asserts stopped/error/title/no pending/notify0 then second service completed/same title/one notification.
