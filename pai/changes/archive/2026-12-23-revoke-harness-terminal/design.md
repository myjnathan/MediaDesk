# Design: Revocation closes unfinished Harness session

After reason becomes revoke, the adapter waits for its in-flight worker/capability to settle and checkpoint outcome to be recorded. The runner path then returns blocked; outer owner invokes runtime.cancel only for unfinished statuses. Completed is preserved and resume remains business-rejected. A real production worker test blocks draft, revokes, observes host signal abort, cancelled checkpoint, cancelled session and rejected resume.
