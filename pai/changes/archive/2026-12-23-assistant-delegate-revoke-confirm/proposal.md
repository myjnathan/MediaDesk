# Change: AI 撤权委托须原句明确确认
## Why
撤权停止未来运行/提醒且不通过普通暂停恢复；仅信模型判断不足以执行高变更动作。
## Capabilities
### New Capabilities
- `assistant-delegate-revoke-confirm`: 模型可表达 delegates.revoke，但宿主回调前必须核验用户原始整句确认。
## What Changes
- 路由增 delegates.revoke；只有 message.trim() 精确等于“确认撤权后台委托「draftId」”才调用控制回调。
- 宿主解析允许 active/paused/stopped/completed，已 revoked 或非唯一拒绝；调用既有 service.revoke。
- 单测与真实 Electron 已完成委托原句撤权；原生 completed 历史保持不可改写。
## Impact
只开放委托撤权并加原句闸门；未开放创建/发布/删除，真实供应商/新打包未验。
