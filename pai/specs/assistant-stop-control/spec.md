# Capability: assistant-stop-control

## Purpose

Provide a visible, truthful stop control while the left assistant is processing.

## Requirements

### Requirement: busy 时显示真实停止入口

渲染器 MUST 在 busy 时以 aria-label 为停止生成的按钮取代禁用发送箭头；点击 SHALL 在 busy 时发送现有 story-stop。空闲时 MUST 恢复发送按钮且空草稿保持禁用。传输失败 MUST 提示而不伪造已停止。
#### Scenario: 挂起路由时点击停止
- **WHEN** 受控模型挂起路由请求，真实 Electron 左侧显示停止生成
- **THEN** 点击后接口收到 story-stop，挂起 HTTP response 被中止

### Requirement: 取消后恢复可继续对话

取消后 MUST 显示明确已停止提示并恢复输入，不得产生故事结果、保存或作品记录；相同消息再次主动发送 SHALL 正常获得模型回答。
#### Scenario: 取消后同消息重问
- **WHEN** 停止挂起路由后再次发送同一知识问答
- **THEN** 输入可用、无故事结果，后续得到正常回答

### Requirement: 范围如实声明

本切片 MUST 只声明左侧 busy 停止与路由取消验收，不宣称真实供应商计费或新打包/安装版已验证。
#### Scenario: 边界核对
- **WHEN** 查看交付证据
- **THEN** 明示受控本地模型与开发 Electron smoke，真实模型/新打包未验
