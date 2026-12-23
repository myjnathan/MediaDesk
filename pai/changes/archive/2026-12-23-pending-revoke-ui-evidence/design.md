# Design: Pending story revocation Electron scenario

- Fixture: `createSmokeHome` temp home contains `恢复素材/雨天补充.md`. After existing confirmation success, UI navigates 资料, 接入文件夹 via dialog, selects fixture file, clicks 引用到对话; waits `.md-ref-chip` containing `雨天补充.md`.
- Loopback model server already drives SIGKILL test and normal confirmation. Add `mode="network"` that invokes `requestStarted` and destroys request socket on end. Use a non-restricted street-photography goal; attempting private-material wording would be rejected locally without network and must not be used to prove failure path.
- Send via real enabled composer button; wait request started and retry group `确认重试生成`; assert checkbox unchecked, confirm disabled. Then navigate 资料 → 来源与授权 → revoke; wait toast `已撤销文件夹授权`, chip detached, chip count 0, retry group count 0, chat text matches revocation invalidation message, model request `paths.length` unchanged.
- Retains all original assertions (SIGKILL survival, unknown blocking, explicit retry save, original revision preserved, one user bubble, errors empty). First attempt failed because restricted goal was rejected locally; replaced with neutral photography goal; second passes.
- Scope: isolated local fixture/loopback only; does not assert real platform receipts.
