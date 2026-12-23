# revoke-harness-terminal Specification

## Purpose

Record terminal cancellation in Harness when delegate revocation ends unfinished execution.

## ADDED Requirements

### Requirement: 撤权完成后落 Harness 取消终态

撤权 MUST 终止在途真实 worker/宿主能力并结算计费检查点；对非 completed/cancelled 会话 MUST 调用 runtime.cancel，后续 resume SHALL 保持 revoked。

#### Scenario: 在途撤权

- **WHEN** production worker draft 在宿主能力中等待时调用 service.revoke
- **THEN** 宿主 signal abort，draft checkpoint cancelled，Harness session cancelled，resume 返回 revoked

### Requirement: 已完成结果不改写

已 completed 的 Harness 结果 MUST NOT 被撤权改写为 cancelled；暂停 MUST 仍保持可显式恢复语义，不冒充直接控制 UI。

#### Scenario: 完成与撤权竞态

- **WHEN** runtime 已持久化 completed 后发生撤权
- **THEN** 保留 completed 历史，仅业务委托保持 revoked 并阻止继续投影
