---
created: 2026-12-21
updated: 2026-12-21
---

# P5.6 · 内容质量调研索引

2026-12-21 · [选题决策已确认](../prd/content-planning.md) · [P5.6.2 已确认](../prd/content-verification.md) · [P5.6.3 已确认](../prd/content-style.md) · [P5.6.4 已确认](../prd/content-visual.md) · [P5.6.5 已确认](../prd/content-cards.md) · [P5.6.6 已确认](../prd/content-video.md) · [P5.6.7 已确认](../prd/content-delivery.md) · [P5.6.8 已确认](../prd/content-quality.md) · [旅程编号](../prd/journeys.md) · [回测与交付](../prd/agent-quality.md)

按功能查编号。末列为 MediaDesk 建议复测项。平台规则限定动作，专业参考用于校准，开源示例仅说明做法。尚无真人盲测或平台写入验证。

| 编号 · 功能 | 来源与适用边界 | 改动后复测 |
|---|---|---|
| CQ01 · 选题与文字 | [CDC 主旨](https://www.cdc.gov/ccindex/tool/page-1.html) · 知识解释先定读者应记住什么 | J04 隐藏标题后能否复述核心判断 |
| CQ02 · 事实与双语审校 | AP [AI 原则](https://www.ap.org/the-definitive-source/behind-the-news/standards-around-generative-ai/) / [更新](https://www.ap.org/the-definitive-source/behind-the-news/updates-to-generative-ai-standards/) · 模型输出待核，译文另审 | J04–05 样本门店增幅 12% 改为 2%，核对中英标题、图、旁白、字幕，不扩大到全行业 |
| CQ03 · 数据图 | ONS [标题](https://service-manual.ons.gov.uk/data-visualisation/guidance/chart-text) / [标注](https://service-manual.ons.gov.uk/data-visualisation/guidance/annotations) · 标明趋势与限定 | J05 单取一张图，核对对象、单位、时段、来源 |
| CQ04 · 视觉 | [W3C 对比度](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · 正文 4.5∶1、大字 3∶1 为网页参考 | J05 手机缩图检查文字、裁切与图层 |
| CQ05 · 分卡 | [baoyu-xhs-images](https://github.com/JimLiu/baoyu-skills/blob/main/skills/baoyu-xhs-images/SKILL.md) · 分卡、风格、布局可分选，张数非平台偏好 | J04 隐藏配文顺读，检查缺页与重复 |
| CQ06 · 字幕与声音 | [W3C 字幕](https://www.w3.org/WAI/WCAG21/Understanding/captions-prerecorded) / [Netflix 简中](https://partnerhelp.netflixstudios.com/hc/en-us/articles/215986007-Chinese-Simplified-Timed-Text-Style-Guide) · 成人节目 9 字/秒、16 字/行、最多两行，仅作预检 | J06 正常速度播放导出文件，静音复看，核对必要声音信息 |
| CQ07 · 视频反馈 | [YouTube 留存](https://support.google.com/youtube/answer/9314415?hl=en) · 回看可能源于没看懂 | J08 对照跳出片段和读者解释，不推断其他平台算法 |
| CQ08 · 小红书 | [托管治理](https://www.thepaper.cn/newsDetail_forward_32741496) / [AI 披露](https://www.ithome.com/0/987/042.htm) · 均为媒体转述，须复核站内规则 | J07 核对标识和账号资格，未证实写入许可时仅人工交接 |
| CQ09 · X 编排 | X 官方 [图片](https://help.x.com/en/using-x/posting-gifs-and-pictures) / [串帖](https://help.x.com/en/using-x/create-a-thread) · 单帖最多四张照片 | J07 五张图改编后不丢信息，首帖独立可读 |
| CQ10 · X 交付 | [X 自动化规则](https://help.x.com/en/rules-and-policies/x-automation) · 禁止非 API 网站自动化 | J07 无合规接口时保留本地稿，禁止桌面代点绕过限制 |

<a id="verification"></a>
## P5.6.2 · 研究与核验

2026-12-21 · [决策与复测 V01–05](../prd/content-verification.md) · 机构实践、技术规范与开源实现分别标注，未实测工具。

| 编号 · 功能 | 源头与适用边界 | 改动后复测 |
|---|---|---|
| CQ11 · 检索 | [DeepSeek Harness Web](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/web/web/README.md) · 搜索和读取分开，搜到不等于读过 | V01 原文打不开不冒充核实 |
| CQ12 · 拆论断 | [Loki](https://github.com/Libr-AI/OpenFactVerification) · 开源拆句和核查优先级，不能保证结论正确 | V02 拆开“宣布”与“已普及” |
| CQ13 · 交叉核查 | [AFP 方法](https://factcheck.afp.com/How-we-work) · 核心事实核查至少两个独立来源，区别事实与意见 | V02 三篇转载不算三份证明 |
| CQ14 · 证据判定 | [AVeriTeC 任务](https://fever.ai/task.html) · 支持、反驳、不足、冲突四态来自评测设计 | V03 区分范围不符与反证 |
| CQ15 · 引用检查 | [ALCE §3.3](https://arxiv.org/pdf/2305.14627) · 分查陈述覆盖与引用相关性 | V03 有链接仍可能错引 |
| CQ16 · 片段回查 | [W3C TextQuoteSelector](https://www.w3.org/TR/annotation-model/#text-quote-selector) · 原文和前后文辅助定位 | V05 重复片段不盲选 |
| CQ17 · 论文更新 | [Crossmark](https://www.crossref.org/documentation/crossmark/) · 可查参与出版方的更正、撤稿，未命中不保证有效 | V04 查原出版方并核对版本 |
| CQ18 · 更正记录 | [AFP 更正实践](https://factcheck.afp.com/corrections) · 说明改动和日期，无平台写入授权含义 | V04 生成更正摘要，不自动改发 |

<a id="style"></a>
## P5.6.3 · 文字编辑与作者风格

2026-12-21 · [已确认决策与回测 W01–06](../prd/content-style.md) · 论文支持试验设计。短文实验、英文数据及开源编辑规则不能替代中文作者盲评。

| 编号 · 功能 | 来源与边界 | 改动后复测 |
|---|---|---|
| CQ19 · 样本检索 | [LaMP](https://aclanthology.org/2024.acl-long.399/) · 比较词义、语义与时间检索 | W03 只读相关例段，对照不加例段 |
| CQ20 · 风格检索 | [RAGs to Style](https://aclanthology.org/2024.personalize-1.11/) · 基准中优势有限 | W02 同文体换话题，排除主题捷径 |
| CQ21 · 模仿边界 | [EMNLP 2025](https://aclanthology.org/2025.findings-emnlp.532/) · 博客论坛的隐含风格更难还原 | W03 非正式表达独立验收 |
| CQ22 · 文体分层 | [跨文体比较](https://aclanthology.org/2026.findings-emnlp.1375/) · 文体影响突出 | W03 同主题分别写口播与帖子 |
| CQ23 · 可纠正偏好 | [GhostWriter](https://arxiv.org/abs/2402.08855) · 18 人试验结合隐式适应和主动教学 | W06 用户纠正后重试 |
| CQ24 · 署名感 | [作者与读者研究](https://arxiv.org/abs/2411.13032) · 创作体验与读者感知分开看 | W01 分问署名意愿和读者理解 |
| CQ25 · 介入程度 | [写作阶段实验](https://arxiv.org/abs/2604.11009) · 短文起草可能降低归属感 | W04 比较轻校与代写的越界改动 |
| CQ26 · 编辑诊断 | [ACL 英文非虚构研究](https://aclanthology.org/2025.acl-long.267/) · 词汇以外还有清晰度和原创性线索 | W05 不把禁词命中当质量结论 |
| CQ27 · 中文审校 | [humanizer-zh](https://github.com/syw2039/humanizer-zh/blob/main/SKILL.md) · 开源规则，保护事实与限定词 | W05 删套话后复核事实，保留作者排比 |
| CQ28 · 英文审校 | [humanizer](https://github.com/blader/humanizer/blob/main/SKILL.md) / [GOV.UK](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/writing-guidelines/right-tone/) · 朗读与具体表达，非 X 规则 | W05 保留有意语气，检查新增空话 |

<a id="visual"></a>
## P5.6.4 · 图片选择与视觉设计

2026-12-21 · [已确认路线与回测 I01–06](../prd/content-visual.md) · 复用 CQ03–05、08–18。来源说明设计依据或工具能力，未经同题成品测试，未选定依赖。

| 编号 · 功能 | 来源与边界 | 改动后复测 |
|---|---|---|
| CQ29 · 图片用途 | [W3C](https://www.w3.org/WAI/tutorials/images/decision-tree/) · 借用信息、装饰、重复的区分，原文讨论替代文本 | I01 图片是否增加信息 |
| CQ30 · 现场证据 | [AP](https://www.ap.org/the-definitive-source/behind-the-news/standards-around-generative-ai/) · 借鉴纪实编辑准则，非通用平台政策 | I02 缺原图不伪造 |
| CQ31 · 素材发现 | [Openverse](https://github.com/WordPress/openverse) · 开放许可检索，仍须回源核对 | I02 用途和署名 |
| CQ32 · 数据图 | [ONS](https://service-manual.ons.gov.uk/data-visualisation/chart-types/choosing-a-chart-type) / [Vega-Lite](https://github.com/vega/vega-lite) · 按关系选图，再用数据绘制 | I03 单点不画趋势 |
| CQ33 · 关系图 | [elkjs](https://github.com/kieler/elkjs) · 排节点和连线，不判断逻辑 | I03 方向与回路 |
| CQ34 · 生成及修改 | [OpenAI](https://developers.openai.com/api/docs/guides/image-generation) · 生成与编辑能力不保证未选区一致 | I04 锁定区比对 |
| CQ35 · 美术方向 | [baoyu-cover-image](https://github.com/JimLiu/baoyu-skills/blob/main/skills/baoyu-cover-image/SKILL.md) · 借用类型、色板、技法、文字、情绪维度 | I05 同系列辨识 |
| CQ36 · 网格 | [IBM](https://www.ibm.com/design/language/layout/tips-and-techniques/) · 借用对齐和节奏，品牌样式不照搬 | I05 主次和留白 |
| CQ37 · 中文断行 | [W3C 中文排版](https://www.w3.org/TR/clreq/) · 行首行尾禁则，须看实际字体 | I05 中英换版 |
| CQ38 · 排版合成 | [Satori](https://github.com/vercel/satori) / [resvg](https://github.com/linebender/resvg) / [sharp](https://github.com/lovell/sharp) · CSS 子集、静态栅格化与图像合成 | I04 换字与重导出 |
| CQ39 · 工作流 | [ComfyUI](https://github.com/Comfy-Org/ComfyUI) · 可记录工作流，不承诺逐像素复现 | I04 复用已批准底图 |
| CQ40 · 成品回读 | [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) · 多语言识别可能误读，须对照原始字段 | I06 漏字和错数 |

<a id="cards"></a>
## P5.6.5 · 专业图文卡片

2026-12-21 · [已确认决策与回测 K01–06](../prd/content-cards.md) · 复用 CQ01、03–05、08–10、35–40。研究来自叙事可视化、新闻传播和网页设计，向中文图卡迁移的效果待验证。

| 编号 · 功能 | 来源与边界 | 改动后复测 |
|---|---|---|
| CQ41 · 阅读路径 | [Segel 与 Heer](https://idl.uw.edu/papers/narrative) · 作者引导与读者探索的取舍，无最佳张数结论 | K01 顺读与跳读 |
| CQ42 · 转场 | [Hullman 等](https://pubmed.ncbi.nlm.nih.gov/24051807/) · 平行结构在研究任务中有记忆优势，不宜套用到所有卡片 | K04 比较页互换 |
| CQ43 · 分享动机 | [Berger 与 Milkman](https://doi.org/10.1509/jmr.10.0353) · 实用性等与新闻分享相关，不能预测小红书推荐 | K03 接收者能否复用 |
| CQ44 · 自动分页 | [Auto-Redbook-Skills](https://github.com/comeonzhj/Auto-Redbook-Skills) · 按高度拆页或整体缩放，不保证语义完整 | K02 超长限定与标题孤行 |
| CQ45 · 主题复用 | [Marp Core](https://github.com/marp-team/marp-core/blob/main/themes/README.md) · 主题和尺寸可分开，幻灯片尺寸不可直接套用 | K04 换尺寸保留视觉角色 |
| CQ46 · 比较基准 | [ONS](https://service-manual.ons.gov.uk/data-visualisation/chart-types/small-multiple-charts) · 同类小多图共用标尺，跨卡比较借鉴此原则 | K04 同数值同尺度 |
| CQ47 · 窄屏重排 | [Hoffswell 等](https://idl.uw.edu/papers/responsive-vis) · 按设备重组信息，未验证社交平台效果 | K02 缩略图与展开图 |
| CQ48 · 图表文字替代 | [W3C](https://www.w3.org/WAI/tutorials/images/complex/) · 简述和详细说明分层，平台字段不同 | K05 只读文字仍知结论与限制 |
| CQ49 · 英文图说 | [X](https://help.x.com/en/using-x/write-image-descriptions) · 结合帖文描述图像，避免无意义重复 | K05 逐图匹配描述 |
| CQ50 · 分镜与布局 | [baoyu 分镜模板](https://github.com/JimLiu/baoyu-skills/blob/main/skills/baoyu-xhs-images/references/workflows/outline-template.md) · 细化 CQ05，借用逐页规划，不绑定确认流程 | K06 改顺序后重查引用 |

<a id="video"></a>
## P5.6.6 · 视频策划、生成与剪辑

2026-12-21 · [已确认决策与回测 M01–08](../prd/content-video.md) · 复用 CQ02、06–07、30、40。以下是公开材料，未接入、计费、安装或实测。供应商、桌面版本或模型变化时按编号复核。

| 编号 · 功能 | 来源与边界 | 改动后复测 |
|---|---|---|
| CQ51 · 分镜 | [Adobe 拍摄脚本](https://www.adobe.com/creativecloud/video/discover/shooting-script.html) · 从故事落实到镜头需求，时长另测 | M01 静音能看懂 |
| CQ52 · 时间线 | [OpenTimelineIO](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/main/docs/tutorials/otio-serialized-schema.md) · 参考轨道、时间范围、素材引用，不能保证效果互通 | M02 重开与局部改稿 |
| CQ53 · 代码动画 | [HyperFrames](https://github.com/heygen-com/hyperframes) · HTML 生成视频，须验证打包、中文字体和离线渲染 | M01 干净设备导出 |
| CQ54 · 渲染对照 | [Remotion](https://github.com/remotion-dev/remotion) / [许可](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md) · React 视频对照，分发前核条件 | M01 同题比片 |
| CQ55 · 合成检查 | [FFmpeg](https://www.ffmpeg.org/ffmpeg-filters.html) · 混音、响度、黑帧、冻结与静音检测，误报需看语境 | M08 刻意停顿与故障 |
| CQ56 · 云生成 | [Seedance](https://docs.volcengine.com/docs/ark/video-generation-tutorial?lang=zh) · 按模型核对输入，任务编号查询和取回 | M03 断线不重复提交 |
| CQ57 · 自管生成 | [Wan2.2](https://github.com/Wan-Video/Wan2.2) / [ComfyUI](https://github.com/Comfy-Org/ComfyUI) · 模型与工作流分开核验，设备适配待测 | M03 无算力降级 |
| CQ58 · 转录对齐 | [WhisperX](https://github.com/m-bain/whisperX) · 词级对齐依赖语言与模型，不能自动证明内容无误 | M04 专名和否定词 |
| CQ59 · 镜头切分 | [PySceneDetect](https://github.com/Breakthrough/PySceneDetect) · 检测切换或淡变，无法决定故事取舍 | M04 保留动作全过程 |
| CQ60 · 粗剪 | [auto-editor](https://github.com/WyattBlue/auto-editor) · 按音量、运动提出剪点 | M04 无声操作不删 |
| CQ61 · 配音 | [CosyVoice](https://github.com/QwenAudio/CosyVoice) · 多语言合成候选，质量与声线授权另验 | M05 复听和重排 |
| CQ62 · 云剪辑 | [火山 AI MediaKit](https://docs.volcengine.com/docs/intelligent-processing/vibe-editing-guide?lang=zh) · 云端智能剪辑与 Web 精调，需核素材外发 | M06 本地限定不上传 |
| CQ63 · 剪映草稿 | [Web SDK](https://docs.volcengine.com/docs/intelligent-processing/web-editing-sdk-guide?lang=zh) / [控制台](https://docs.volcengine.com/docs/video_on_demand/ClippingthroughConsole?lang=zh) · SDK 的 exportDraft 与控制台操作分开，翻转、轨道位置和字体可能有差异 | M06 实机重开逐轨核对 |
| CQ64 · 桌面自动化 | [pyJianYingDraft](https://github.com/GuanYixuan/pyJianYingDraft) · 项目注明其批量导出限 Windows 剪映 6 及以下，不能外推当前 Mac | M07 错窗暂停 |
| CQ65 · 其他编辑器 | [Premiere UXP](https://developer.adobe.com/uxp/) / [FCPXML](https://developer.apple.com/documentation/professional-video-applications/importing-fcpxml-data) · 插件操作与文件交换分验 | M06 可编辑性与损失 |
| CQ66 · 对话剪辑 | [CapCut 与 ChatGPT](https://www.capcut.com/tools/capcut-x-codex) · 参考对话到编辑器交接，不代表国内剪映向第三方开放同一接口 | M07 检查目标应用与工程 |

<a id="delivery"></a>
## P5.6.7 · 原生适配、一键分发与结果核对

2026-12-21 · [已确认决策与回测 P01–08](../prd/content-delivery.md) · 复用 CQ08–10、49。以下为文档能力和产品案例，未验证 MediaDesk 应用资格、具体账号或真实写入。上线前复核平台、账号类型、内容类型、动作与地区。

| 编号 · 功能 | 来源与边界 | 改动后复测 |
|---|---|---|
| CQ67 · 分端编辑 | [Buffer](https://support.buffer.com/en-us/articles/scheduling-posts-4Qdld7giAZ) · 共用起稿再分端编辑，原生改编质量需另测 | P01 保留平台手改 |
| CQ68 · 排期 | [Postiz](https://github.com/gitroomhq/postiz-app) · 参考多渠道管理和调度，不能推定本机离线可执行 | P06 关机与错过时间 |
| CQ69 · 内容搬运 | [Wechatsync](https://github.com/wechatsync/Wechatsync/blob/v2/README.md) · 参考多站同步体验，浏览器登录态不证明自动写入许可 | P02 无权交接 |
| CQ70 · 小红书 | [分享开放平台](https://agora.xiaohongshu.com/) · 页面显示暂停接入，分享能力不能证明任意桌面账号可写草稿或代发。治理反证见 CQ08 | P02 无许可不代填 |
| CQ71 · X 身份 | [UsersClient](https://docs.x.com/xdks/typescript/reference/clients/users) · 读取当前授权用户稳定 ID，不能只看昵称 | P03 同名换号 |
| CQ72 · X 媒体 | [上传状态](https://docs.x.com/x-api/media/get-media-upload-status) · 需要处理的媒体按建议间隔查询，成功也仅代表素材就绪 | P04 视频处理中 |
| CQ73 · X 草稿及发布 | [PostsClient](https://docs.x.com/xdks/typescript/reference/clients/posts) · 草稿创建与列表、创建帖子与按 ID 查询分开。草稿字段受限，列表不完整时不得据此重建或删除 | P04 草稿与帖子分验 |
| CQ74 · X 自动化 | [X 规则](https://help.x.com/en/rules-and-policies/x-automation) · 禁止非 API 自动化及重复或高度相似的多账号发帖 | P03 禁止网页兜底 |
| CQ75 · 公众号草稿 | [微信开放文档](https://developers.weixin.qq.com/doc/subscription/api/draftbox/draftmanage/api_draft_add.html) · 新增草稿，账号实际权限另核 | P02 草稿回读 |
| CQ76 · 公众号发布 | [提交](https://developers.weixin.qq.com/doc/subscription/api/public/api_freepublish_submit.html) / [查询](https://developers.weixin.qq.com/doc/subscription/api/public/api_freepublish_get.html) · 受理后仍可能失败，发布和群发分开 | P05 延迟失败 |
| CQ77 · 抖音 | [创建视频](https://open.douyin.com/platform/resource/docs/openapi/video-management/douyin/create/create-video) · 申请权限、用户授权、每次代发明确感知，审核期间仅自己可见 | P07 审核不是公开 |
| CQ78 · YouTube | [视频资源](https://developers.google.com/youtube/data/reference/rest/v3/videos?hl=en) · 设置 publishAt 有私密且从未发布等条件，核对时区与实际可见性 | P06 平台排期 |
| CQ79 · TikTok | [内容发布](https://developers.tiktok.com/docs/en/content-posting-api-overview) / [交互要求](https://developers.tiktok.com/docs/en/content-sharing-guidelines) · 直发与用户接续分流，核对审核、用户同意和隐私限制 | P07 私密可见 |
| CQ80 · 结果复查 | [X 用户帖子](https://docs.x.com/x-api/users/get-posts) · 账号近期结果只提供候选，查不到或同文多条不能据此判失败或成功 | P05、P08 回执遗失 |

<a id="quality"></a>
## P5.6.8 · 成品标准与回测样本库

2026-12-21 · [已确认决策与样例 Q01–08](../prd/content-quality.md) · 复用 CQ01–07、24、40、55、67–80。研究提供检查方法，未给出适用于本产品的达标分数。项目仅作设计参考，未接入或上传样本。

| 编号 · 功能 | 来源与边界 | 改动后复测 |
|---|---|---|
| CQ81 · 真实终点 | [Anthropic](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) · 最终环境与执行记录分看，多次运行观察波动 | Q06 核实两端结果 |
| CQ82 · 主张核验 | [FActScore](https://aclanthology.org/2023.emnlp-main.741/) · 逐条核对事实支持，不能据比例忽略一条关键错误 | Q02 跨媒介更正 |
| CQ83 · 理解 | [CDC](https://www.cdc.gov/ccindex/tool/faq.html) · 借用明确受众与主旨的方法，原领域为公共健康传播 | Q03 抽卡复述 |
| CQ84 · 人评 | [人工评价实践](https://aclanthology.org/W19-8643/) · 分项评价，不移植总分 | Q01 署名与理解分列 |
| CQ85 · 顺序偏差 | [ACL 2024](https://aclanthology.org/2024.acl-long.511/) · 模型比较受呈现位置影响，交换顺序不能消除全部偏差 | Q08 换序与分歧 |
| CQ86 · 跨语言 | [MQM 研究](https://aclanthology.org/2021.tacl-1.87/) · 结合上下文归类误译，原生改编允许重组 | Q02 保留限制和立场 |
| CQ87 · 图像关系 | [GenEval 2](https://github.com/facebookresearch/GenEval2) · 数量、属性、关系，无法证明版面专业 | Q04 数量与角色互换 |
| CQ88 · 视频连续性 | [VBench](https://github.com/Vchitect/VBench) · 主体与背景连续、运动平滑，不能判断故事是否成立 | Q05 识别突变 |
| CQ89 · 转码 | [VMAF](https://github.com/Netflix/vmaf) · 同源对齐参考片与转码片比较，不能评价不同剪辑的创作价值 | Q05 对照导出损失 |
| CQ90 · 语音 | [JiWER](https://github.com/jitsi/jiwer) · 有校订文本时定位字词差异，独立复听专名、语气与否定 | Q05 漏读“不” |
| CQ91 · 样本隔离 | [LangSmith 数据集](https://docs.langchain.com/langsmith/manage-datasets) · 借鉴版本与分组，数据留在获准位置 | Q07 隔离同源变体 |
| CQ92 · 同题对照 | [Promptfoo](https://github.com/promptfoo/promptfoo) · 提示与模型对照、自动检查，不能代替打开真实导出物 | Q08 更新前后对照 |

## 调整与复核

PRD 或 Issue 引用稳定编号（如 CQ09）。平台规则、服务资格或工具版本变化时，复读原文，记录日期和差异，更新受影响规格与对应旅程用例。旧编号不复用。更多渠道反证见[交付边界](counterevidence.md)。

**待验证**　用知识解释、数据比较、作者评论三类同题样本，匿名对照一稿改写和共享证据后分别策划，交换展示顺序。记录读者复述偏差、作者署名意愿和补救时间。若独立策划增加返工又未减少误读，缩小适用范围。
