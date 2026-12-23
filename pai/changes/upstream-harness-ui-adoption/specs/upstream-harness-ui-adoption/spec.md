# upstream-harness-ui-adoption Specification
## Purpose
MediaDesk 拥有并维护产品层；Agent 能力来自固定版本、随应用捆绑的官方 DSH 完整内核，旧自研 Harness 完全退役。
## ADDED Requirements
### Requirement: 捆绑官方完整内核
MediaDesk SHALL bundle the official DSH engine for model loop, tools, context tracking/compaction and session state; Agent execution MUST NOT depend on a separately installed DSH application or the self-built Harness runtime.
#### Scenario: 普通多轮聊天
- WHEN 用户连续提出普通问题并追问上下文
- THEN 官方 DSH 内核完成上下文管理与回复，不调用业务工具也不创建故事或委托。
#### Scenario: 隔离启动
- WHEN 以隔离 MediaDesk 数据启动测试构建
- THEN 捆绑的 DSH 只使用隔离账户目录及回环受控入口，退出时清理子进程，不能连接真实平台账号。
### Requirement: MediaDesk 自有产品层
MediaDesk SHALL retain its own Electron/React product UI and business data; upstream DSH UI is not wholesale substituted for MediaDesk's creator workspace.
#### Scenario: 无模型配置仍可管理作品
- WHEN 未配置模型或模型不可用
- THEN 作品、图文资料和设置等产品界面保持可用，Agent 区准确说明不可用而非伪造回复。
### Requirement: 工具经官方插件适配且宿主强制授权
MediaDesk business tools SHALL be registered through the bundled DSH plugin contract. Account isolation and paid/revoke confirmation MUST be enforced by MediaDesk host code from the current raw user turn.
#### Scenario: 未满足付费确认
- WHEN 用户笼统要求创建委托或模型自行试图撤销委托
- THEN 宿主适配器拒绝副作用，不启动付费步骤，官方轨迹显示未执行。
### Requirement: 旧自研 Harness 完全退役
Production MUST NOT import or call the old custom Harness runtime, custom native-tool assistant loop, old story/background wrapper or fragmentarily copied DSH chat components after replacement acceptance. Old tests for those implementations SHALL be removed rather than kept as a parallel architecture.
#### Scenario: 完成替换后删除旧实现
- WHEN 官方内核路径通过隔离 Electron 与打包验收
- THEN 仓库不再包含旧自研 Harness 生产代码、入口、可执行测试或残留配置；纯业务模块和许可证记录单独保留。
### Requirement: 真实未知状态不自动重放
Unknown billable outcomes SHALL remain unknown and MUST NOT be automatically replayed; cancellation claims require the bundled runtime request actually be aborted.
#### Scenario: 取消与结果未知
- WHEN 用户停止在途模型调用或供应商连接在确认结果前中断
- THEN 宿主区分实际取消和未知计费结果；未知时明确 blocked 且不会自动重发。
