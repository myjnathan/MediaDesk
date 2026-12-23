# Change: 采用 LobsterAI 式捆绑 DSH 内核，退役 MediaDesk 自研 Harness
## Why
用户确认：MediaDesk 学习网易有道 LobsterAI 的已验证路径——保留自己的产品壳、数据和业务，将完整官方 DSH Runtime 捆绑为 Agent 内核；此前自行实现的 HarnessRuntime、故事/委托编排器、原生工具聊天循环及局部抄来的聊天壳全部属于待删除的旧实现。不要把它改成依赖用户另行安装的 DSH，也不继续扩展自研 Agent。
## Capabilities
### New Capabilities
- `upstream-harness-ui-adoption`: MediaDesk Electron 自包含固定版本官方 DSH Runtime；官方负责推理循环、上下文组装/压缩、会话持久化、工具和状态；MediaDesk 仅保留自有 UI/业务数据、经官方插件注册的业务工具及宿主侧账号/授权闸门。
## What Changes
- BREAKING: 删除自研 `packages/core/src/harness`、`assistant-agent/chat`、`story-harness`、后台委托 Harness 宿主桥及对应烟雾/测试/构建产物；不得留下双循环或死代码。
- 按 LobsterAI 方式将官方 DSH 固定版本随 MediaDesk 构建、打补丁和分发；不依赖用户安装的 DSH，不把 DSH 官方 UI 整包复制覆盖 MediaDesk 产品界面。
- 用自有无头结果替换旧运行时前，先完成等价业务工具与隔离验收；不因删除旧代码而宣称为完成迁移或交付占位回复。
- MIT 来源、上游版本和本地适配补丁可追溯。
## Impact
删除约数千行自研 Harness/委托桥/原生工具 Agent 及专属验证；新增捆绑运行时、插件适配与迁移证据。模型真实付费调用仍外部验证，不自动重放未知计费结果。
