# UX-04 · 从选题到成品

2026-12-19 · 本地体验版，保留已安装版本。右上角拼图打开扩展中心。

## 一次创作

1. 在工坊素材库导入有明确文件名或标签的图片。例如「布偶猫」。
2. 在对话输入「帮我搜索故宫博物院，写一篇小红书图文，限 100 字」。左侧列出检索来源。单独查资料可用 `/search 故宫博物院`，不必配置写作模型。
3. 右侧小红书视图逐页核对封面、正文、标签。自动配图用主题词匹配本机素材的文件名、标签、说明和文件夹。已手动配图时保留原图。未命中或素材不可读时使用本地插画。可选仅插画或纯文字。导出采用同一渲染流程。
4. 切换公众号核对标题、阅读时间、段落与排版。公众号使用可复制的文章格式，图集封面不自动上传。两个预览均为本地模拟，平台二次处理仍需实测。

## 扩展边界

- 技能。随包保留 [宝玉技能集](https://github.com/JimLiu/baoyu-skills/tree/bf1ff076e25f8da4a339eb1c8cf03361fea5ea4c) 五份 SKILL.md 和 [花叔设计](https://github.com/alchaincyf/huashu-design/tree/43dc901889c24750a5661fd8defdd98695c57155) 一份 SKILL.md 及各自 MIT 许可。选择依据为 [skills.sh 宝玉项目](https://skills.sh/jimliu/baoyu-skills) 与 [花叔项目](https://skills.sh/alchaincyf/huashu-design) 的安装统计、任务匹配度和再分发许可。安装数不能证明真实使用量。桌面适配按场景提取文字规范，不执行脚本或发布动作。导入带 name、description 的 SKILL.md 后，输入 /技能名 调用，正文最多取 900 字符，所有技能合计上限 1600 字符。只使用可信来源。
- MCP。复用现有服务配置、连接测试、工具列表和拉取草稿。仅配置可信服务，stdio 将启动本机程序。扩展未新增发布权限。
- 搜索。参考 [DeepSeek Harness 的 Search API 提供方](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/web/web-deepseek-api/src/search.ts)。默认仅在明确要求时查中文维基百科。DeepSeek Search 和 Brave Web Search 分别使用独立密钥，可能计费。始终开启会发送本轮提取的查询，关闭则停止检索。最多取五条结果，依据摘要辅助写作，未逐页阅读全文。最近 200 个检索链接可从聊天中直接打开。缺密钥、失败和无结果均单独提示。
- 记忆。输入「记住我喜欢简短的标题」或在扩展中手动添加。保存到应用数据目录下的 creator/memory.json。区分画像和备注，保留记录时间与更正时间，历史提问才召回已更正的旧版本。最多保留 50 条生效记录和 120 个总版本，按词匹配，每轮召回最多 600 字符。关闭后停止自动记录与召回。删除同时清除该条历史版本，聊天记录和已发送给写作模型的上下文不随之撤回。

## 设计依据与未覆盖范围

[PIN AI](https://github.com/Edge-AI-HQ/proactive-assistant) 与 [Rowboat](https://github.com/rowboatlabs/rowboat) 提供了克制提醒、本机可迁移的思路。[Graphiti](https://github.com/getzep/graphiti) 提醒区分事实变化和获知时间。本版只追踪记录与更正时间，未自动推断事件发生日期。[Hermes](https://github.com/NousResearch/hermes-agent) 和 [OpenClaw](https://github.com/openclaw/openclaw) 用于审视画像、会话和工具的边界。参考 [memU 输入投影](https://github.com/NevaMind-AI/memU/blob/62b8d2aa2f5cc113d883ce9c10268a8cbeecf173/src/memu/app/memorize/input.py#L59-L72) 及[写入前后比对](https://github.com/NevaMind-AI/memU/blob/62b8d2aa2f5cc113d883ce9c10268a8cbeecf173/src/memu/app/memorize/lifecycle.py#L171-L232)。只接收用户明确要求记忆的文字，模型回复和工具结果不作为本人经历。写入采用进程内串行、替换前重读和原子重命名。

运行 `bash scripts/verify.sh` 后再运行 `node scripts/smoke-conversation-workspace.mjs`。使用隔离数据目录，不接触正式发布账号。
