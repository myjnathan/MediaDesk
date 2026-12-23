# pending-revoke-ui-evidence Specification

## Purpose

Verify real Electron user-visible behavior when authorization for an attached material is revoked while a story confirmation is pending.

## ADDED Requirements

### Requirement: 待确认故事资料撤权后分组与引用自动清理

真实 Electron 场景 SHALL 挂载隔离目录资料并将其引用到对话，模型网络失败后显示“确认重试生成”分组且默认未勾选/按钮禁用；真实撤销该文件夹授权后 MUST 自动移除 `.md-ref-chip`、清除待确认分组、聊天显示授权变更/原待确认失效提示且不增加模型请求；既有 SIGKILL 阻塞自动重放/显式确认重试断言 MUST 保持通过。

#### Scenario: 真实待确认撤权

- **WHEN** 临时素材 `恢复素材/雨天补充.md` 被引用，网络失败请求返回确认码，“确认重试生成”出现，用户实际点击撤销授权
- **THEN** chip detached、分组消失、只见授权失效提示，无新模型调用；页面和控制台错误为空
