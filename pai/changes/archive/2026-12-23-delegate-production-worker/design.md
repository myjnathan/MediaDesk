# Design: Production delegate worker and host-owned result

## Process and resource boundary

The real Electron shell passes a resolved production worker entry to BackgroundDelegateService. Build emits the worker asset beside the main bundle for development and unpack smoke; electron-builder copies that emitted file through extraResources so the packaged entry exists outside asar in resources. The resolver prefers existing resources entry and otherwise uses the emitted sibling. Electron launches its executable as Node with ELECTRON_RUN_AS_NODE in the already-minimal child environment.

The worker needs no workspace files. Core runHarnessWorker gains allowWorkspaceRead default true to preserve existing normal worker policies. Production passes false, so argv allows only the entry file and never adds process.cwd, avoiding Finder-launched `/` or repository root grants. The bridge still runs under Node permission model and does not claim an OS network sandbox.

## Authorized call and trusted result

The parent knows the dispatched host step. Worker input contains only that step name. Inside the allowlisted delegate.execute handler, the host validates requested step equality before touching runner, uses an invoked/violated latch so only one matching call is possible, re-reads the current active delegate and account, computes research prior from host checkpoint state, and calls the existing real runner with the lifecycle signal. Duplicate/mismatched calls are rejected before a second paid invocation.

The worker stdout result is untrusted and never becomes business data. The parent stores the resolved hostResult and returns only that stored result after the worker exits and the handler completed exactly once without protocol violation. Thus a compromised worker cannot rewrite candidate content or substitute draft output into research. If duplicate/mismatch occurs after a valid paid call, the step is rejected as an uncertain outcome so it cannot be recorded completed with attacker data.

## Failure, cancellation and verification

Abort kills the worker and aborts the host capability signal; real production worker pause test observes actual host runner abort, cancelled draft checkpoint and known DELEGATE_CANCELLED. Invalid worker entry stops before host runner call. Tests use malicious generated workers that issue wrong-step plus valid calls, duplicate valid calls, or return tampered stdout; runner counts are zero/one and returned data remains host value. Core tests prove false allowWorkspaceRead still handles capability IPC while direct workspace reads fail.

Not covered as complete: story still uses host business runner, production Electron end-to-end delegation is pending packaging smoke, bridge limit/unknown semantics retain earlier conservative classifications, and no real provider/account network validation is claimed.
