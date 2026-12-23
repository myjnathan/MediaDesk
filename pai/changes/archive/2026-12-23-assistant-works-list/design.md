# Design: Host-owned read-only capability

The model emits only works.list, never an IPC channel or database query. works.ts binds the capability to the existing bilingual-list handler. assistant-chat summarizes the returned real array deterministically (count and at most ten titles), so no second story/model call is required. Invalid storage or listing failures propagate without a fabricated reply. Story generation remains a separate allowlisted action. This does not claim arbitrary MediaDesk API access, mutation actions, real-provider model evidence, or installed-app CUA validation.
