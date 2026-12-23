# alert-id-post-show Specification

## Purpose

Ensure failed notification display never consumes the stable dedupe id, and revoked candidates never expose or retain pending alerts.

## ADDED Requirements

### Requirement: 稳定提醒 ID 仅在展示成功后占用

桌面通知器 MUST 在实际 show 正常返回后才把 id 记入当前进程去重集合并按256上限裁剪。show 同步抛错 MUST 透传且不记录该 id，允许后续同 id 真正展示；已成功展示的同 id 后续 MUST 抑制。测试 disabled MUST 不探测支持性、不展示；非测试 unsupported MUST 抛错且不占 id。

#### Scenario: show 首次抛错同 id 重试

- **WHEN** 注入 show 第一次抛错，随后同 id 调用两次
- **THEN** 第一次抛出；第二次实际展示；第三次被去重；shown 仅一条

### Requirement: 撤权原子清除待提醒

revoke SHALL 在同一次锁内记录转换中写 status=revoked 并删除 alertPending，再保存；返回记录、list 与重启持久状态 MUST 一致且不补发已撤权提醒。

#### Scenario: completed 且待投递的委托被撤权

- **WHEN** 持久记录 completed/candidateAlerts/alertPending=true 后调用 revoke 并重启
- **THEN** revoke 返回 revoked 且无 alertPending，list/存储相同，resumeOnLaunch 通知0次
