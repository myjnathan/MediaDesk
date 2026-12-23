# Change: 左侧通用聊天与模型故事路由第一切片

## Why
左侧输入此前固定执行故事生成，普通知识问答也会进入创作门禁。先接模型决定的 reply / story.generate 路由，允许普通回答零业务调用，再保留原始故事错误码。

## Capabilities
### New Capabilities
- `assistant-chat-routing`: 左侧输入先由模型输出受控 JSON，再决定普通回答或故事生成。

## What Changes
- 新 assistant-chat 模块与可注入 routeAssistantIntention，严格校验 reply 或 story.generate。
- works 将原有故事入口与 assistant-chat 入口接入路由；工作流失败保留错误码。
- 渲染器按 reply 直接显示，不保存、不计故事检查点；story 结果走原流程。

## Impact
只覆盖 story.generate 一个能力；其他 MediaDesk 接口、工具调用协议、路由计费/取消、真实模型与 CUA 新构建实测未完成。
