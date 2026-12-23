# Design: Revocation-aware pending story retry

## State and revocation

- `AppState.attachmentRevocationEpoch: number` initializes 0 and increments on every `removeAttachedRefsForFolder(folderId)` call. This method is invoked by `useLibrary.revokeFolder` only after backend `libraryApi.revoke` succeeds.
- Attached library files carry `folderIds:[file.folder.id]`; cited Wiki topics carry unique `folderIds` derived from `topic.citations[].folderId`. Story submission copies `folderIds` into each snapshot pair. `dependsOnRevokedFolder` matches that dependency list, direct `lib:${folderId}/...` prefixes, and conservatively matches legacy `wiki:` refs lacking `folderIds` on any revocation.
- The store removes matching refs from both `attachedRefs` and `storyRetry.refs`. If no pending retry or no pending ref matched, only epoch/attached refs change. If some matched but some remain, `storyRetry.localText` is recomputed from remaining snapshot texts in original order with `join("\n\n").slice(0,16000)` and `storyRetryConfirmed` resets false. If none remain, `storyRetry` becomes null and confirmation false. Unrelated Wiki topics depending only on other folders remain.
- Manual `removeAttachedRef`, `clearAttachedRefs`, replacing same-ID text, and adding B/C do not touch pending refs; confirmed retry continues sending original goal+snapshot and consumes only exact `{id,text}` pairs on success as established by F25-R1.

## In-flight revocation

- `runStory` captures `attachmentRevocationEpoch` with account epoch at start. On `CONFIRM_RETRY_REQUIRED` catch, if revocation epoch changed, it does not persist `storyRetry` and clears confirmed. It replaces displayed error/assistant text with a clear authorization-changed message requiring a new submission, so no dead confirmation button is shown. If response succeeded before revocation, existing work is saved as before (revocation does not edit existing works); this path only governs pending retry snapshots.
- Other known/unknown errors keep prior behavior; account stale guard still runs first.

## Limits and validation

- Covers renderer-side revocation through `removeAttachedRefsForFolder` for direct library refs and cited Wiki dependency metadata; legacy unknown Wiki refs are invalidated conservatively. It does not retroactively revoke already sent requests, change saved works, or revalidate other clients. Backend authorization remains the authority for library access.
- Red baseline reproduced both pending snapshot retention and in-flight recreation. Green tests cover A+B→A revoke, only-A revoke, in-flight revoke and existing F25/flow regressions. Independent review checks timing and manual removal non-regression.
