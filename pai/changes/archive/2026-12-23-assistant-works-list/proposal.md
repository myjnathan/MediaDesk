# Change: 模型选择只读作品列表能力
## Why
通用聊天只能决定回答或生成故事；用户询问已保存作品时模型没有受控接口可选择。
## Capabilities
### New Capabilities
- `assistant-works-list`: 模型在允许清单中选择只读作品列表，宿主执行并用真实列表形成回答。
## What Changes
- 路由合法决定增 works.list；宿主通过既有 bilingual-list 读取，不调用故事模型；结果仅摘要数量与最多10个标题。
- 真实 Electron 普通回复与模型选择作品查询两轮均无故事工具、无作品保存。
## Impact
只增只读作品查询；其他 MediaDesk API 未开放，非真实模型结果。
