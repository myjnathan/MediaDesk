# Change: 全量撤权清除待确认时同步失效提示

## Why

F25 撤权会清除全部引用对应的 `storyRetry` 并隐藏确认控件，但 `error` 与尾部 assistant 仍保留“请核对模型用量后明确选择重试”，指向已不存在的按钮。用户需要看到授权已变更、原待确认已失效并重新选择资料的提示。

## What Changes

- `removeAttachedRefsForFolder` 在过滤后快照为空时清除 `storyRetry`/勾选，并在当前 `error === pending.message` 时把 error 与尾部匹配的 assistant 文本替换为“引用资料授权已变更，原待确认目标已失效；请重新选择资料后再提交。”；当前错误已变化则不覆盖。
- 部分撤权仍有可确认剩余资料时保持旧确认消息与重新勾选；手动移除、在途撤权、既有成功/失败流程不变。
- 先补无头红灯断言 error/助手文案 /授权已变更/，更新 F25 flows、harness 文档、无头回归与 PAI。

## Capabilities

### New Capabilities
- `story-revoke-clear-message`: 全量撤权使待确认快照失效后的错误与助手提示一致性。

### Modified Capabilities

## Impact

仅改渲染器 store 的撤权全量分支、F25 状态测试与文档；不改安全检查或模型交互，不代表真实账号撤权回执。
