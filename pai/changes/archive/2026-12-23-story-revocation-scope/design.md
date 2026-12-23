# Design: Dependency-scoped revocation fencing

## Ledger

- `AppState.revokedFolderEpochs` stores last revoked sequence per folder; `attachmentRevocationEpoch` remains a monotonic sequence. `removeAttachedRefsForFolder` increments it and records `{ [folderId]: sequence }` even when no attached/pending ref matched.
- `storyRefFolderScope(ref)`: if `folderIds` is an array, seed its unique folder ids; if `id` starts `lib:` parse the folder before first slash, merging with seed; malformed lib (no slash) becomes unscoped conservative. If no folderIds array and id starts `wiki:`, unscoped true; other refs without deps (web/manual) scoped-empty. Explicit `folderIds: []` on wiki acts as known no dependency.
- `invalidatedByRevocation(ledger, startEpoch, refs)`: unscoped → `ledger.attachmentRevocationEpoch !== startEpoch` (any revocation since submit); scoped → any folder in scope with `revokedFolderEpochs[id] > startEpoch`. Revoking unrelated folder changes global epoch but not that folder's mapping, so authorized B stays valid. New chat/identity reset epoch 0 and ledger {}; account stale guard protects old requests.

## Story and store behavior

- `runStory` captures start epoch and submitted refs. After awaiting story and account-stale check, if invalidated it sets busy false, appends assistant "引用资料授权已变更，本次在途结果未保存；请重新选择资料后再提交。", sets error/toast and clears retry, returns before `bilingual-save`. A result that returned and passed this check then entered save is outside the fence (documented race boundary; no backend revocation API change).
- Catch with `CONFIRM_RETRY_REQUIRED` computes `authorizationChanged` by the same submitted-ref check. Affected refs get no pending snapshot/auth message; unrelated revocation leaves normal confirm handling.
- Store removal continues filtering attached and pending via same scope (explicit folder deps or unscoped), recomputing text/check state and all-revoked prompt as R2/R4.

## Verification and known limits

- Red tests: in-flight success after revoking folder-a previously called save (saves=1/doc); now saves=0, error includes 授权已变更/在途结果未保存. With pending folder-b, revoking unrelated a previously removed pending with auth error; now preserves refs, recheck and retry succeeds; revoking c during retry in-flight still saves because B unaffected.
- Does not retroactively delete works already saved before revocation nor cancel a save IPC already dispatched. Not real account revocation evidence.
