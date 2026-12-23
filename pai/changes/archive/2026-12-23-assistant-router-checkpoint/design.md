# Design: Shared store with isolated router operation keys

workHandlers resolves one StoryCheckpointStore from deps or storage and passes an object with that same instance to storyTools and runAssistantChat. This avoids two in-memory snapshots overwriting each other. Router uses an account-scoped hash under a separate assistant-router prefix, so it cannot collide with story goal keys.

Before a model call, acquireAssistantRouteOperation checks unknown/pending entries. Without explicit confirmRetry it throws typed CONFIRM_RETRY_REQUIRED before any fetch. With confirmation it cancels the old operation then begins a new one. guardedAssistantCompletion marks the operation done only after the provider returns; transport/protocol exceptions mark unknown and runAssistantChat reports typed confirmation instead of falling into story execution. A done checkpoint does not cache answers forever: intentionally asking the same question again starts a new operation.

Tests cover unknown blocks without automatic call, explicit confirm starts one retry, done permits a fresh intentional call and pending without confirm never begins a second call. Existing recovery smoke proves story confirmation/revocation still work with shared store. Cancellation of an in-flight router fetch, real provider behavior and new packaged smoke remain outside this slice.
