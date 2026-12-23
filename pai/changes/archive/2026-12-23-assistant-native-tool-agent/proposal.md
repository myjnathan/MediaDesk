# Change: 左栏原生工具调用多轮聊天 Agent
## Why
左栏此前每句话都强制模型返回单个 MediaDesk JSON 决定，普通聊天和知识问答受限，模型也无法先了解上下文再选择工具。
## Capabilities
### New Capabilities
- `assistant-native-tool-agent`: 左栏以 OpenAI 兼容原生 `tools/tool_calls` 进行自由聊天和多轮工具调用，仅在确有需要时执行 MediaDesk 能力。
## What Changes
- 新增共享多轮 Agent：普通聊天直接自然语言回答；工具结果以 `tool` 消息回填后模型继续回答，最多 6 轮/8 次工具。
- 携带最近 20 条、最多 24000 字符的真实用户/助手文本历史，不发送界面展示用的工具轨迹。
- 工具集涵盖生成、只读列表/资料检索、暂停/继续/撤权/创建；创建和撤权仍核验最新原始用户整句，模型不能独自触发；重复变更本轮不重放。
- 每轮模型调用独立检查点，未知不自动重试；停止信号在模型/工具边界传播。
## Impact
旧 routeAssistantIntention 兼容单测保留；生产左栏切到原生 Agent。已过开发与最新打包 Electron 的真实协议烟雾；真实供应商行为仍由用户正式配置验证。
