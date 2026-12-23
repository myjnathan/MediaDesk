# Capability: assistant-native-tool-agent

## Purpose

Make the MediaDesk left pane behave like a normal tool-using chat agent: free conversation first, MediaDesk capabilities only when needed.

## Requirements

### Requirement: 普通聊天自由回答

无工具调用时 SHALL 直接返回模型自然语言文本；MUST NOT 强制 JSON、创建故事或调用宿主动作。
#### Scenario: 普通问答与多轮上下文
- **WHEN** 用户连续讨论同一话题
- **THEN** 模型收到此前真实 user/assistant 文本并自由回答；宿主动作调用 0

### Requirement: 原生工具选择与结果回填

需要本机能力时 SHALL 通过 OpenAI-compatible tools/tool_calls 调用白名单工具，把真实摘要以 tool 角色回填，由模型继续自然回答。
#### Scenario: 查看作品或授权资料
- **WHEN** 模型调用 works_list 或 library_recall
- **THEN** 宿主读取当前账号真实数据，模型收到带来源或结果摘要后回答；普通会话不会创建作品

### Requirement: 付费/撤权安全闸门保持

delegates_create 和 delegates_revoke SHALL 在宿主前核验最新原始用户消息精确等于确认句；弱请求、不同主题或不同选项 MUST 不调用宿主。相同变更本轮 MUST NOT 重复调用。
#### Scenario: 模型恶意在弱措辞下提议付费动作
- **WHEN** 用户说“帮我创建…”或“请撤权…”而模型仍返回对应工具
- **THEN** 执行器返回未执行原因，真实委托列表不变；精确原句后才执行

### Requirement: 每轮计费边界与停止

每轮模型调用 SHALL 使用检查点；未知结果 MUST 不自动重放。停止 SHALL 取消在途请求或在下一模型轮前终止。
#### Scenario: 挂起模型请求
- **WHEN** 用户点击停止生成
- **THEN** HTTP 中止、UI 恢复并可重试
