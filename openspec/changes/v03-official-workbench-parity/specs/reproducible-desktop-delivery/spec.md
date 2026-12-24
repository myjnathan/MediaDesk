# Spec Delta: reproducible-desktop-delivery

## Purpose

让桌面候选、签名级别、安装回滚与验收数据清理可重复且如实披露范围，不用临时联网或模糊删除支撑交付声明。

## ADDED Requirements

### Requirement: 可重复的离线候选构建

桌面候选构建 SHALL 优先使用已锁定且版本校验通过的本地 Electron 分发或缓存，不把临时联网下载作为默认成功前提；构建 MUST 输出版本、关键运行时版本、资源哈希与签名级别。

#### Scenario: 正常目录包

- **WHEN** 开发者运行标准目录打包命令且本机依赖与 Electron 分发完整
- **THEN** 不联网下载 Electron，产生可识别的版本化候选与构建清单，清单中 `app.asar` SHA-256 与产物一致

#### Scenario: 本地分发缺失或版本不匹配

- **WHEN** 缓存的 Electron 版本与锁定版本不符
- **THEN** 构建明确失败并说明所需版本，不静默用错误 Electron 或未签名网络下载继续

### Requirement: 签名与发布级别诚实

本地候选 MAY 使用 ad-hoc 重签并记录为本地测试产物；正式发布 MUST 使用授权 Developer ID、Hardened Runtime、公证与票据验证。没有凭据时 MUST NOT 把 ad-hoc、打包成功或工程绿灯写成正式已签名发布。

#### Scenario: 本地安装

- **WHEN** 本地候选完成重签、严格验签、安装后版本与哈希回读一致
- **THEN** 报告明确 ad-hoc/local_artifact 级别、回滚位置和安装后进程可启动

#### Scenario: 正式签名凭据缺失

- **WHEN** 发布流程需要 Developer ID 或公证凭据但环境没有授权
- **THEN** 正式发布在对应门禁停止并报告缺口，本地候选不受影响也不冒充正式发布

### Requirement: 可审计的验收数据清理

验收留在正式数据中的测试候选 SHALL 通过先导出精确 ID/来源清单、用户确认、再按 ID 幂等隔离或删除；MUST NOT 按标题、时间或“像测试”模糊删除，也不得触碰用户真实作品、批准或未知来源记录。

#### Scenario: 清理已确认清单

- **WHEN** 管理员确认仅删除清单中带明确测试标记的候选 ID
- **THEN** 输出逐项结果与回滚位置，重复运行无额外删除，未列 ID 与所有作品保持不变

#### Scenario: 清单含未知来源

- **WHEN** 某候选不能证明由本轮验收创建或不在确认集合
- **THEN** 保留该项并标记跳过，不猜测删除
