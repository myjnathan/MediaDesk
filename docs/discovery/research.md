---
created: 2026-12-20
updated: 2026-12-21
---

# 调研综合 · 创作者在哪一步损失工作成果？

[返回审核页](README.md) · 2026-12-20 至 21 日。产品资料为公开说明和项目存档，未做同机竞品实测。没有市场份额、销量、留存或支付数据。原调研分享页本次只返回标题，九项来源以[提案 05.1 的研究表](../architecture-review/proposal-05.html)为据。

## 证据账本

| 编号 | 观察与来源 | 能支持的判断 | 限制或反证 |
|---|---|---|---|
| E1 | 旧版使用反馈，曾遇到给出目标后直接出文、没有按需查找资料，登录后台仍不能发送，保存入口不清 | 生成之后仍需明确保存、交付和恢复状态 | 单人旧版本体验，不能推断当前版本仍有同一缺陷 |
| E2 | [已批准的阶段决策](../factory/phase-a.md)优先小红书图文和成品预览，侧栏与外部操作从 A 开始验收 | 有明确平台和交付目标 | 36/45 是选入规划的比例，未证明用户优先级 |
| E3 | [A04](../prd/A04.md)、[A-E2E](../prd/A-E2E.md)已有单页改稿、二次打开与失联对账场景。历史记录区分模拟接收与真实平台 | 可用现有产品做对照，减少从零试做 | 需求文字和已合并回归都不能证明真实采用 |
| E4 | 下表所列工具公开支持部分相同任务 | 单纯生成和连接动作已有替代 | 直接反驳“能生成多页就是独占优势”。尚无证据证明对手做不到完整流程 |

## 赛道与替代方案

| 创作者的选择 | 已可借用的能力 | 要在同题比较中查明 |
|---|---|---|
| 继续用自己习惯的聊天、排版和平台工具 | 保留熟悉的编辑方式，切换成本低。具体工具以观察为准 | 实际复制、找图、重述和重排各花多久？组合是否已经足够好？ |
| [RedInk](https://github.com/HisMax/RedInk) | 官方说明包含大纲、逐页编辑、多图生成、单页重生成 | 换第二页后，旧版、出处和手改能否一并找回？ |
| [AFFiNE](https://github.com/toeverything/AFFiNE) 等资料工作台 | 文档和白板可组织同一批内容 | 从资料到可用笔记还有多少手工转换？ |
| [小红书 MCP](https://github.com/xpzouying/xiaohongshu-mcp) 与平台后台 | 项目列出图文投递功能 | 发布与私有草稿是不同动作。必须核对授权、账号、可编辑状态和唯一回执 |
| [HyperFrames](https://github.com/heygen-com/hyperframes) 等视频工具 | 可以从 HTML 制作 MP4 | 视频能否解决图文用户的首要阻力？未出现真实需求前单独评估 |

**九项目如何取舍。** 提案中的 AFFiNE、Obsidian Remotion 用来研究资料与成品联动。anything2explainer、GBRO Collage Info、Vibe Knowledge Awards 用来研究知识解释、风格和静音可读性。HyperFrames、BB-Video、Director X、one-minute-remotion 用来研究渲染、质检、局部编辑和配音。以上分类描述借鉴意图，不代表完成接入或通过测试。

## 需求证据与竞争判断

**E5 · 任务断点。** 单一需求样本显示，大纲补全、将论证转成独立可读的卡片、逐端手工搬运均可能阻断交付。缺少实测频次、耗时和损失，不能据此排序。单页修改与重开仍属可靠性要求。

**E6 · 双语适配。** 小红书中文与 X 英文可用来检验同一观点能否按读者重组图文。现有[静态样稿](sample/README.md)仅从主题起草，未验证保留原大纲、采用意愿或平台送达。样稿张数不构成产品限制。

**E7 · 长期协作。** 需求提出可查看和修正的个人知识、对话共创与逐步委托。长期复用、付费意愿、减少改稿均未证实。数据来源和权限边界见[产品战略](strategy.md)。

| 新增对照 | 从公开资料能确认什么 | 要做的同题检验 |
|---|---|---|
| [Napkin AI](https://www.napkin.ai/) | 可从文字生成候选视觉表达，用户选择并导出 | 单张示意图做好后，整组卡片的论证次序还要自己安排吗？ |
| [Beav](https://github.com/Jamailar/Beav) 和 [XHS AI Content Studio](https://github.com/KemiZHANG/xhs-ai-content-studio) | 两者的项目说明已覆盖小红书素材或研究、写作和图像组织 | 用自己的大纲，能否保持作者立场，得到适合两个平台的表达？ |
| [Wechatsync](https://www.wechatsync.com/index.html) | 官方描述多平台内容同步、草稿后续发布 | 核对所需渠道和图文格式是否实际可用。同步一份文章与为两端重编是两项能力 |
| [X 发布接口](https://docs.x.com/x-api/posts/create-post) 与 [小红书创作服务平台](https://creator.xiaohongshu.com/) | X 的创建帖子接口会产生外部动作。创作者后台入口的存在不证明第三方有自动写草稿权限 | 分开验证生成、已填入、草稿、已发布四个状态。只做纸面试验时两个平台都标未发送 |

以上是公开说明对照，未实机横评。不能据此宣称竞品缺少某功能。最重要的对照仍是创作者现在使用的 AI、制图工具和两个平台后台的组合。

## 四类能力的直接竞争 · 2026-12-21

| 领域 | 公开资料展示的能力 | 对本项目的挑战 | 同一任务还要核实什么 |
| --- | --- | --- | --- |
| 个人 Agent | [Muse](https://muse.ai/)提供多端会话。[Hermes](https://hermes-agent.nousresearch.com/)列出持续记忆、技能、定时任务和浏览器操作。[OpenClaw](https://docs.openclaw.ai/concepts/memory)有文件记忆机制 | 记忆、定时运行和调工具已有通用替代 | 能否只用授权的内部资料理解本人，分开两个账号的偏好 |
| 个人表达 | [Delphi](https://new.delphi.ai/blog/the-delphi-style-guide-make-your-digital-mind-unmistakeably-you)提供数字分身风格指导。[Jasper](https://help.jasper.ai/hc/en-us/articles/18618693085339-Brand-Voice)提供品牌语调控制 | 风格配置本身很难形成优势 | 改稿后能否区分长期偏好和一次性例外，英文重写是否改变立场 |
| 视觉与视频 | [RedInk](https://github.com/HisMax/RedInk)支持图文大纲编辑和局部重生成。[Napkin](https://www.napkin.ai/)从文字生成视觉表达。[HyperFrames](https://github.com/heygen-com/hyperframes)用 HTML 制作视频 | 单独出图或渲染视频有成熟组件可对照 | 隐去配文，读者能否从卡片复述作者观点和理由 |
| 多平台运营 | [Buffer](https://support.buffer.com/en-us/articles/getting-started-with-buffers-publishing-features-adhqleECyT)支持按渠道定制。[WeChatSync](https://www.wechatsync.com/index.html)支持同步草稿。[AiToEarn](https://github.com/yikart/AiToEarn/blob/main/skills/aitoearn/SKILL.md)描述了通过 MCP 生成媒体、排期及分发 | 最直接的竞争来自创作与发布一体化工具 | 小红书与 X 的具体账号、图文重编、草稿回读、公开发布和失败恢复需逐项确认 |

表中仅记录公开描述。未核实的功能保留为未知。表格无法证明任一产品已打通目标双端，也不能证明存在市场空白。

**投入判断。** 通用 Agent 加多平台运营工具是较强替代方案。对照时计入首次配置和后续重复使用的成本。单项出图、排期、风格设置已有替代，优先验证从一次改稿到下一篇创作能否持续省去重复决定。若只在搬运阶段节省时间，收窄到交付能力。若组合工具同样省力，重审独立产品的增量价值。

**交付边界。** [X 自动化规则](https://help.x.com/en/rules-and-policies/x-automation)与实际账号权限需在平台试验前复核。无法确认的写入能力保持未知。
