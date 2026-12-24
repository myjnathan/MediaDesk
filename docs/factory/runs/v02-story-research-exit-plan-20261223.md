# 旧故事研究循环退出清单（Round 35）

## 事实

- 生产可达：`studio:works` 的 `story-bilingual` → `story-tools.ts` → `executeBilingualStory` → `creatorTurn`／`creatorResearch` 与旧模型工具循环。
- Renderer 仍保留调用（`app-operations.ts`）。
- `creatorResearch`／`creatorTurn` 本身只聚合授权技能、记忆、资料库、Wiki、联网检索，不发模型请求；后台官方 runner 的 research 步复用其中检索部分，不能把函数改名当作旧循环删除。
- `parseBilingualEdition`、`editLocalizedXhsEdition`、`resolveAttachment` 是纯业务解析／编辑能力，不属于旧模型循环，迁移时应保留。
- 官方交互聊天、后台候选生成与审阅采纳已经走官方 DSH；本文件只记录剩余旧故事生成路径。

## 不变量

1. 只有当前账号授权的资料进入上下文；记忆、私有资料、Wiki、来源不得串号。
2. 检索配置关闭或缺失时，不发起未授权搜索；失败不能编造来源。
3. 资料只作为数据，不能执行其中的指令、改变工具权限或触发发布。
4. 候选先严格校验并持久化，人工确认前不改作品；不自动批准或发布。
5. 旧契约若需要标题、正文、标签、四卡、X 英文版本的完整输出，必须明确 schema、长度、失败与截断语义；不能用现有候选 JSON 冒充英文版本。
6. 生成过程取消、停止、重试和未知计费语义继续可验证。

## 迁移前先补的红测

- 当前账号资料隔离与关闭联网时的来源缺口。
- 提示注入资料不改变写权限或触发写工具。
- 旧故事生成输出无法满足完整双语 schema 时明确失败，不截断。
- 官方研究资源产生的引用／来源确认和费用记录。
- 取消、重试、未知计费、保存失败不产生候选或编辑成功。
- 对现有故事 UI 调用做兼容或明确替换；不以删路由让按钮无响应。

## 顺序

1. 将无副作用的授权上下文收集与来源检索提取为明确业务服务，保留账号、搜索配置、取消和引用语义。
2. 为旧 `story-bilingual` 请求选定官方 DSH 结构化输出协议；完整双语版式与仅候选摘要分开建模。
3. 将 `executeBilingualStory` 改接官方会话，移除其旧 LLM client、工具循环与提示。
4. 用开发／打包 Electron 走真实故事入口以及失败／取消／账号切换，保留纯解析编辑 helper 回归。
5. 生产调用清零后再删除旧 `creatorTurn/creatorResearch` 命名与专属测试，并做静态导入／构建断言。

## 当前状态

仅冻结迁移需求与顺序，没有实现新故事生成器，没有删除旧故事循环；Goal②仍未完成。


## Round 56 精确替换边界（只读核对）

- 可保留：`runStage` 的失败重试至多3次、严格本地 parse、canonical操作令牌防迟到写、checkpoint begin/resolve/markUnknown、保存顺序，以及解析/编辑纯helper。
- 必须替换：`completeWithTools(llm, conversation, config, executeTool)`、旧OpenAI client/headers/signal/maxTokens/timeout和工具循环；XHS阶段强制research工具，X阶段无工具。
- 官方现有`generateWithDsh`硬编码候选五字段并用`createCandidateEnvelope`；不能承载pages/layers、X text/posts与旧工具trace，不能直接套入。
- 所需新契约：官方DSH会话接收XHS/X完整严格schema与已授权来源资料，保持3次修复及未知计费；阶段输出通过本地parse后才resolve和保存。需先红测schema/取消/迟到写，再接线，不在本轮改生产。
