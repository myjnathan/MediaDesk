# wiki-revoke-ui-evidence Specification

## Purpose

Prove through the real Electron renderer, not only pure tests, that revoking a folder authorization automatically removes a cited Wiki reference derived from that folder.

## ADDED Requirements

### Requirement: 派生 Wiki 引用经真实界面撤权后自动移除

隔离 Electron E2E SHALL 在默认账号打开由授权文件夹派生且存在依据的专题，点击“引用依据”并观察到对话区对应 `.md-ref-chip`；随后进入“来源与授权”点击“撤销授权”，成功后 MUST 不手工移除而自动观察到该 chip detached、全部引用 chip 数为 0；既有排除来源、作品/备注保留、原文件未变与账号隔离断言 MUST 继续通过。

#### Scenario: 雨雾题材真实 UI 撤权

- **WHEN** 打开由 `素材库/湖面.txt` 派生、已核对来源的“雨雾题材”，点击“引用依据”，再撤销 `素材库` 授权
- **THEN** 引用 chip 自动消失且后续专题显示已排除来源、手写观点仍在；脚本无页面/控制台错误并输出撤权自动移除通过说明
