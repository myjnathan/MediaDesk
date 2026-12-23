# Tasks
- [x] 1.1 原生 tools/tool_calls Agent 与允许工具/参数校验
- [x] 1.2 左栏历史透传、工具轨迹、逐轮检查点与取消
- [x] 1.3 单元、真实 Electron 开发与打包端到端验收
- [x] 1.4 完整验证、归档与最终状态

证据：新 Agent 测试覆盖普通自由回答无工具、原生 tool_calls/tool 回填、历史透传、模型恶意弱确认拒绝、精确确认执行、故事结果直达、模型失败 unknown。真实开发与重新打包 Electron 烟雾均原生协议通过；同步迁移 story/bilingual/continuity/recovery/search-relevance 五套故事 E2E 夹具到原生工具协议，完整 verify 8/8、261 tests（260 pass、1既有 live skip）。发布候选已重新构建并覆盖安装至 /Applications，以正式配置 deepseek-flash 启动；真实供应商付费行为未验。

补充（Round 2）：副作用防重放加固——暂停/恢复/撤权/创建/故事工具执行一次即直接返回真实摘要并结束本轮，不再为了润色追加模型调用；同一模型响应若混合控制/付费工具与其他工具，整组拒绝且不执行。新增混合批量测试；新 Agent 单测5/5、开发/打包原生烟雾通过；完整 verify8/8、262 tests（261 pass、1既有live skip）；再次重建并覆盖安装、以正式deepseek-flash配置驻留。真实供应商付费行为仍外验。

补充（Round 3）：增强自由聊天提示（可靠中文助手、追问前文目标与限制、story goal 自包含、工具失败不编造）并默认不显式强制 tool_choice；为不支持 tools 的兼容模型增加首轮 HTTP400/422 明确协议拒绝的一次降级：先关闭 unknown 检查点再走自由文本 JSON 兼容路由，网络/超时/鉴权/非工具拒绝不降级重试。协议拒绝测试用真实首个带 tools 请求返回400→第二无tools成功并验证检查点done。新 Agent 单测6/6；完整 verify8/8、263 tests（262 pass、1既有live skip）；重新打包烟雾与安装。真实供应商行为未验。

补充（Round 4）：按用户要求优先复用 GitHub 开源方案。从官方 `deepseek-ai/deepseek-harness`（MIT，commit `9e7a0955611d0ce6ad198b8b750cbb90ee1d120b`）直接移植 `packages/client/ui-chat/src/client/chat/use-scroll-follow.ts` 到左栏，保留文件头来源与完整 MIT 声明于 `THIRD_PARTY_NOTICES.md`，仅展开构造参数属性满足 erasableSyntaxOnly。左栏改用它控制读者上翻停止跟随、近底恢复、用户新输入回到底部、平滑滚动可被手势中断。新增两份纯行为单测与真实 Electron 长会话滚动断言；完整 verify8/8、265 tests（264 pass、1既有live skip），重新打包烟雾并覆盖安装驻留。未整包引入依赖 Cordis 插件运行时的整套 UI；真实供应商未验。

补充（Round 5）：从 GitHub 官方 MIT 仓库对应 npm 源包 `@deepseek-ai/dsh-client-ui-primitives@0.3.0-rc.4` 直接编译其原始 `src/client/markdown/MarkdownText.tsx` 与全部随包 Markdown/CodeBlock/KaTeX 模块（未自写解析器或富文本渲染）。Vite 别名 `@mediadesk/dsh-markdown-source` 指向官方源码，按官方 package.json 安装其必需依赖，类型声明仅描述所用公共接口。映射 `--dsw-*` token 到 MediaDesk 设计 token；为官方 KaTeX 字体与代码高亮加入 CSP 必需的 `font-src data:` 与样式属性许可。真实 Electron 测试标题/粗体/行内代码/可复制代码块/列表/表格/KaTeX 全部 DOM 与零浏览器错误，屏幕截图核对中文排版。完整 verify8/8、265 tests（264 pass、1既有live skip）、knip通过，打包264MB应用及聊天/基础烟雾通过并覆盖安装。真实供应商行为未验。

补充（Round 6）：按“下载代码学习”要求保留官方 GitHub 稀疏检出在项目外 `~/Documents/Codemylife/reference/deepseek-harness`（commit `9e7a0955611d0ce6ad198b8b750cbb90ee1d120b`，17MB，含 ui-chat/ui-conversation/ui-primitives）。阅读 ui-chat README 与 MessageIconActions、ui-conversation README 和 clipboard 实现后，Vite 直接编译官方 `use-clipboard-copy.ts`/`clipboard.ts`，按官方行为给每条用户和助手消息加复制按钮、成功后1秒复选反馈、卸载清理计时器；仅用项目 lucide 图标和现有设计 token 重写外壳。真实 Electron 成功点击助手及用户“复制消息”→按钮语义变“已复制”，并截图核对消息布局；完整 verify8/8、265 tests（264 pass、1既有live skip）、类型/架构/knip/打包聊天与基础烟雾通过并再次覆盖安装。真实供应商仍外验；官方完整插件 UI 依赖Cordis未整包引入。

补充（Round 7）：继续学习官方 `ui-chat/RunningStatus` 与 `ui-primitives/TextShimmer.tsx`；Vite直接编译官方 TextShimmer，挂起模型阶段用其无障碍活动扫光并每秒显示“已等待 N 秒”，支持 reduced motion。真实 Electron held-route 验证状态文本含计时且1.1s后递增、停止后仍取消请求并恢复；类型/架构/knip/build与开发烟雾通过，完整verify8/8、265 tests（264 pass、1既有live skip），重新打包聊天及基础烟雾通过。只读检查正式库观察到真实用户故事失败：多次在模型阶段数毫秒内成为 STORY_UNKNOWN，worker journal 只保留通用 harnessMessage，原始 BriefingUpstreamError 网络/超时或HTTP原因未显示；保留用户正式窗口和待确认状态，未覆盖安装本轮候选。后续应先补故事失败诊断/可观察性，不将未知误报成功或擅自付费重试。
