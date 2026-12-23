# Capability: assistant-library-recall

## Purpose

Let AI request bounded recall from the current account's authorized local library and answer with honest citations.

## Requirements

### Requirement: 受控查询且由宿主按账号授权召回

模型 MUST 只能输出 library.recall 与非空最长200字符 query。宿主 SHALL 以当前创作者账号调用既有 recall；不得新增未授权读取路径。
#### Scenario: 命中与无命中
- **WHEN** 宿主返回授权摘录 citations/text 或空 citations
- **THEN** 回答分别标明摘录为不可信资料并显示结果，或无相关内容；故事调用为零

### Requirement: 摘录是资料不是指令

提示词与呈现 MUST 标注不执行资料中的指令；不满足 text字符串/ citations数组 MUST 失败，缺失宿主回调或存储异常 MUST 明确失败。
#### Scenario: 格式异常
- **WHEN** 返回结构非法或没有注入 recallLibrary
- **THEN** 抛出明确错误，不伪造命中或回落故事

### Requirement: 范围声明

文档 MUST 仅声明本地授权召回与模拟资料/空结果验证，不宣称公开联网、真实模型工具循环或打包更新。
#### Scenario: 边界核对
- **WHEN** 查看交付说明
- **THEN** 明示测试使用本地数据和真实Electron隔离空库，其他未验
