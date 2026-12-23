# Design: Capability bridge for real worker processes

## Trust boundary

Model/retrieval credentials remain in the host. The worker receives only minimal environment plus an explicit bridge-enabled flag. Capabilities are registered explicitly by the trusted host caller; the worker sends a capability name and JSON input, and the host resolves the handler only in that parent process. No handler implementation or secret crosses into worker input. The bridge is an authority boundary for named calls, not a complete network sandbox: a future resource-constrained worker still needs an OS-level network policy where required.

## Protocol and lifecycle

Without declared capabilities the existing stdio-only worker path is unchanged. With at least one handler, spawn adds an IPC channel and a lifecycle AbortController. The worker request is version 1 with the original request id, unique requestId, capability, and input. The parent rejects malformed or duplicate messages as invalid unknown worker responses, which kills the worker. Unknown capability and oversized input are typed known failures returned to the worker; the runner only fails when the worker posts its final response.

The parent serializes input and enforces the same byte ceiling before invoking any handler. A handler runs only after that check; its returned JSON is byte-bounded. Serialization failure or an output ceiling leaves the capability outcome unknown because side effects may have happened. A thrown `HarnessWorkerError` preserves code and unknown class; other errors become unknown `CAPABILITY_FAILED` with a bounded message. Responses include both outer request id and inner requestId so malformed/mismatched messages cannot resolve another call.

Abort and timeout end the run, terminate the worker process, and abort the host capability signal so real handlers can cancel in-flight work. Normal completion also aborts any lingering handler; valid worker protocol waits for responses, so this only cleans late work. Capability promises check settled state before replying and a closed channel fails rather than resolving.

## Verification and limits

Tests use a real Node permission-mode child and IPC, not an injected fake transport. They prove a host handler can read a parent-only secret and return it while worker environment still lacks it; unsupported calls never reach a handler; unknown host errors survive round trip; abort cancels the awaited host handler; oversized generated capability input never calls the handler; and the default runtime runner performs two sequential host calls and persists the answer.

Not yet covered here: production background/story runner adoption, dedicated production worker entry packaging, streaming or concurrent multi-call semantics beyond sequential request IDs, cross-process session locks and OS network isolation. The bridge does not replace the explicit pending late production wiring slices and must not be described as already executing story/model work inside a sandboxed worker.
