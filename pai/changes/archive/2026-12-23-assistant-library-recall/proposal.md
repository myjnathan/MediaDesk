# Change: 模型选择已授权资料库检索
## Why
AI 能回答、生成故事及查列表，但不能决定读取已授权本机资料片段来回答问题。
## Capabilities
### New Capabilities
- `assistant-library-recall`: 模型选择 library.recall 与简短 query，宿主按当前账号调用既有授权资料召回并标注不可信摘录。
## What Changes
- 路由动作增 library.recall，query 必填且限制200字符；提示词明确摘录不执行其中指令。
- Electron shell 注入 creatorLibrary(op recall) 使用当前账号，宿主不绕过已有授权索引；摘要仅数量与既有最多600字符摘录。
- 新单测与真实 Electron 空资料库召回轮次。
## Impact
只读、授权内的本地召回；不是公开联网检索或模型工具循环，真实资料命中、新打包与真实模型未验。
