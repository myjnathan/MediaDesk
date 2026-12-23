# Design: Save-point authorization fence

## Wire scope

- `storySubmissionFolderScope(submittedRefs)` unions `storyRefFolderScope` folders and ORs unscoped (legacy wiki/malformed lib). Missing deps refs (web/manual) yield empty/false and omit field.
- `runStory` sends `attachmentScope` only on `bilingual-save`, alongside edition/sources. Existing story request shape unchanged.
- `parseSaveAttachmentScope(raw)`: undefined→null (legacy manual save no check); else object with `folderIds` string[] ≤64, each 1..200 chars, optional boolean `unscoped`; deduplicates folderIds. Invalid shape throws Chinese message surfaced as EDIT_FAILED.

## Lock and persistence

- `saveWithAttachmentScope(dataDir, accountId, doc, scope)`: null or empty scoped deps saves as before. `unscoped` rejects before save because source cannot be verified. Nonempty `folderIds` computes `location = accountLocation(dataDir,"library.json",accountId)`, same key `creatorLibrary` uses for attach/revoke/read. Inside `withLock(location.file)`: assertNoSymlinks, readLibraryDoc, build active set (`!revokedAt`), reject if any scope folder missing/inactive (`引用的资料已撤销授权或不属于当前身份，请重新选择资料后再保存。`), otherwise `saveBilingualDocument`. Save holds lock through write, so revoke and save are linearized at library lock acquisition.
- Renderer pre-save `invalidatedByRevocation` remains: usually avoids IPC, shows in-flight lost message. If revocation occurs after check and before main lock, main rejects with EDIT_FAILED; app catch clears retry/pending and shows returned message. If save already holds lock/completes, revocation is later and saved work stays (no rollback).

## Compatibility and limits

- Manual existing bilingual saves omit attachmentScope and keep behavior. Renderer only adds scope when dependencies exist. A compromised renderer could omit field; this is local IPC consistency rather than OS sandbox boundary. No changes to backend account APIs, historical works, or real platform receipts. Tests cover scope parser behavior (missing field preserved), revoke queued before save blocked under held lock, and completed save retained after subsequent revoke.
