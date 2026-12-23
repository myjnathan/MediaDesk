# Change: 真实 Electron 验证派生 Wiki 引用撤权自动移除

## Why

F25-R2 的派生引用撤权修复此前由纯构造器测试与 store 状态测试覆盖；现有 `smoke-library` E2E 在撤销前已手工点掉 file/wiki chip，因此未验证真实 `citeTopic → useLibrary hook → attachedRefs → revoke → removeAttachedRefsForFolder → 对话 chip` 接线。若 Hook 漏传 `folderIds` 或 UI 撤权未调用 store，单测仍会通过但真实产品仍保留撤权资料引用。

## What Changes

- 扩展 `scripts/smoke-library.mjs`：回到默认账号打开由 `素材库` 派生的专题“雨雾题材”，真实点击“引用依据”，等待对话区 `.md-ref-chip` 含“雨雾题材”；随后重新进入资料并点击“撤销授权”，toast 后断言该 chip 自动 detached 且所有 chip 数为 0，不手工移除。
- 继续验证撤销后专题排除来源、备注/手写观点保留、文件原样与账号隔离等既有断言；点击引用后界面自动回创作区，因此显式再次导航资料。
- 同步 F25 flows 增加 L2 E17 与 Harness 验证说明；只改 E2E 脚本与 PAI 文档，不改业务代码。

## Capabilities

### New Capabilities
- `wiki-revoke-ui-evidence`: 真实 Electron 中派生 Wiki 引用经界面撤权后自动移除的端到端证据。

## Impact

仅本地回环/隔离 Electron 资料库验证；证明真实 UI 接线与自动移除，不代表真实平台账号撤权回执或真实模型生成验收。
