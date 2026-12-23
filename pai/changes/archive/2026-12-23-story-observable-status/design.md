# Design: Story run progress from Harness

storyTools retains the active run identity only while a request is in flight. Its status method loads that session from storage and projects no secrets. The renderer polls only while busy, ignores stale epochs, and stops scheduling once busy ends. This is progress display; no direct control API is added.
