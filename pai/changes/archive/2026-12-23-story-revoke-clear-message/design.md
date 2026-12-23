# Design: Revocation invalidation message

- In `removeAttachedRefsForFolder`, when pending refs exist and filtering leaves zero, build `message = "引用资料授权已变更，原待确认目标已失效；请重新选择资料后再提交。"`.
- If `state.error === pending.message`, return error=message and map `chatMessages` so only the last item is rewritten when it is assistant with `text === pending.message`; otherwise keep chatMessages unchanged. This avoids overwriting a newer unrelated error or modifying earlier history.
- Clearing snapshot/confirmed and epoch increment remain as before. Partial revoke path unchanged: error still matches pending.message, panel remains with confirmed false. In-flight revoke uses app-operations separate message (no snapshot from old refs).
- Red baseline: after revoking sole pending ref, `storyRetry` null but error remained old “明确选择重试”. Green test checks both error and trailing assistant contain 授权已变更; existing partial revoke test still expects panel.
