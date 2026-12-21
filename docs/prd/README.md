# MediaDesk 产品需求地图

> [工程交付地图与领取顺序](../factory/wbs.md) · 首版为小红书中文与英文 X。旧 A–E 专项保留验收终点，先对照 #50 和当前工作包，不按历史排期直接派工。

[P6.1 总体架构 · 已确认](../architecture/README.md) · [P6.2 Agent 与 Harness · 已确认](../architecture/harness.md) · [P6.3 作品与数据 · 已确认](../architecture/works.md) · [P6.4 知识与记忆 · 已确认](../architecture/memory.md) · [P6.5 工具与安全 · 已确认](../architecture/tools.md) · [P6.6 专业内容生产 · 已确认](../architecture/production.md) · [P6.7 平台交付 · 已确认](../architecture/delivery.md) · [P6.8 工程与验收 · 已确认](../architecture/engineering.md) · [P6.9 技术验证与迁移 · 已确认](../architecture/migration.md)

**[P5 一致性审查与首版验收地图](p5-review.md)** · 首版按 P4 / P4.1 与已确认的 P5 执行。旧编号用于追踪专项，不直接决定首版先后。

## 开发按需读取

**L0 · 先定位**　从下表选任务。确认只代表产品方向，讨论稿、原型和旧样稿不可当作实现证据。执行仍须对照[产品约定](../product.md)、[跨模块规则](rules.md)、对应 Issue 和回归编号。若旧规格与新决定冲突，先列出差异，不能凭演示放宽权限。

| 要改什么 | L1 · 只读命中的需求与用例 | L2 · 需要理解取舍、界面或失败时再展开 |
|---|---|---|
| 选题与价值 | [P5.6.1 已确认](content-planning.md) · J03–05 | [双语样稿](../discovery/sample/README.md)仅供讨论，[主动边界](agent-background.md) |
| 搜索、引用、纠错 | [P5.6.2 已确认](content-verification.md) · R1–6、V01–08 | [A02](A02.md) · [资料流转 L01–06](library/flows.md) · [CQ11–18](../discovery/content-quality.md#verification) |
| 风格、改稿与偏好 | [P5.6.3 已确认](content-style.md) · W01–06、J05、J08 | [记忆范围](agent-memory.md) · [CQ19–28](../discovery/content-quality.md#style) |
| 图片选择与视觉设计 | [P5.6.4 已确认](content-visual.md) · I01–06 | [事实约束](content-verification.md) · [CQ29–40](../discovery/content-quality.md#visual) |
| 专业图文卡片 | [P5.6.5 已确认](content-cards.md) · K01–06、J04–05、J07 | [视觉设计](content-visual.md) · [CQ41–50](../discovery/content-quality.md#cards) |
| 视频策划、生成与剪辑 | [P5.6.6 已确认](content-video.md) · M01–08、J06、B01–06 | [首版边界](../discovery/definition.md) · [CQ51–66](../discovery/content-quality.md#video) |
| 原生适配与分发 | [P5.6.7 已确认](content-delivery.md) · P01–08、J07 | [草稿](A05.md) · [平台版本](C01.md) · [排期](D01.md) · [CQ67–80](../discovery/content-quality.md#delivery) |
| 成品标准与回测样本库 | [P5.6.8 已确认](content-quality.md) · Q01–08、[自检与改进](agent-quality.md) | [首版指标](../discovery/definition.md) · [CQ81–92](../discovery/content-quality.md#quality) |
| 工作区交互 | [用户旅程](journeys.md) · [导航归属](information-architecture.md) | [原型场景与演示边界](studio/README.md) · [资料库图示](library/README.md) |
| 自主执行与交付 | 按下方 P5.5 链接选择专题 · [质量检查](agent-quality.md) | [首版范围与历史差异](../discovery/definition.md) · [交付反证](../discovery/counterevidence.md) |

**L3 · 追到源头**　需要核对规则时效、参数、反例或争议时，从 [CQ 索引](../discovery/content-quality.md) 只打开对应原文。选定行为和验收判据已清楚即可停止。交接只传需求编号、适用边界、用例编号和必要产物链接。中间产物保留在原专题，注明日期、状态和用途；不复制整篇调研、私人样稿或对话。新决定更新唯一规格和入口，旧稿标历史。

## 分阶段入口

[P5.7.1 体验设计原则](experience-principles.md) · 五项原则与六项取舍已确认，T01–06 待验证 · [P5.7.2 工作空间与交互状态 · 已确认](workspace-states.md) · [P5.7.3 个人 Agent 对话体验 · 已确认](conversation.md) · [P5.7.4 成品展示与专业编辑 · 已确认](creative-editing.md) · [P5.7.5 辅助模块交互 · 已确认](supporting-modules.md) · [P5.7.6 连续交互走查 · 待审核](studio/README.md) · [P5.7.7 主流程收尾 · 原型已复测，待审核](experience-review.md) · [UX01–18 调研索引](../discovery/experience-research.md)

[P5.1 核心用户旅程](journeys.md) · [P5.2 信息架构](information-architecture.md) · [P5.3 视觉评审](visual/README.md) · [三案对照](visual/compare.html) · [P5.4 交互原型](studio/index.html) · [体验指南](studio/README.md)

[P5.5.1 Agent 自主工作与作者决策权](agent-autonomy.md) · [P5.5.2 自主任务规划与执行](agent-execution.md) · [P5.5.3 上下文与个人记忆](agent-memory.md) · [P5.5.4 工具与模型调度](agent-tools.md) · [P5.5.5 后台工作与主动性](agent-background.md) 均已确认。[P5.5.6 自我检查与持续改进](agent-quality.md)已确认。

[P5.6 调研索引](../discovery/content-quality.md) · [P5.6.1 创作价值与选题策划](content-planning.md)已确认。[P5.6.2 专业研究与事实核验](content-verification.md)已确认，分阶段实现。[P5.6.3 文字编辑与作者风格](content-style.md)已确认，分阶段实现。[P5.6.4 图片选择与视觉设计](content-visual.md)已确认，分阶段实现。[P5.6.5 专业图文卡片](content-cards.md)已确认，分阶段实现。[P5.6.6 视频生产](content-video.md)已确认，分阶段实现。[P5.6.7 多平台适配与交付](content-delivery.md)已确认，分阶段实现。[P5.6.8 成品标准与回测样本库](content-quality.md)已确认，分阶段实现。

整体交互与资料库方向已确认，实际使用待验证。**资料库** · [资料库专项入口](library/README.md) · [P4.1 范围](../discovery/library-definition.md) · [P5.1 六条业务流程](library/flows.md) · [P5.2 信息架构](library/architecture.md)。[P5.3 资料库设计](library/visual.md) · [P5.4 直接体验](studio/index.html#sources)。

一位创作者从一句目标开始，在同一份作品上取材、编辑、交付并复盘。**判断是否完成，看用户回来后能否继续使用最后核实的版本。**

[旧版模块演示](prototype.html) · [跨模块约定与验收](rules.md) · [全流程联测](A-E2E.md) · [通用 Loop 与角色安排](../factory/agents/loop.md)

体验新版请在本机打开 `studio/index.html`，无需安装依赖。GitHub 阅读者可直接查看下列流程图和各页交互表。所有示例均为设计演练，未连接模型、账号或平台。

## 从输入到交付

```mermaid
flowchart TD
  G[一句目标] --> K{需要制作作品吗}
  K -->|否| Chat[直接回答或只润色]
  K -->|是| Plan[A01 制定步骤]
  Plan --> Research{允许且需要外部资料吗}
  Research -->|是| Web[A02 检索或引用选段]
  Research -->|否| Local[使用授权的本地资料]
  Web --> Make[A04 成品预览与改稿]
  Local --> Make
  Make --> Save[A07 保存并重开]
  Save -->|只做本地| Done[作品库继续编辑]
  Save -->|明确要草稿| Check{账号、版本和授权一致吗}
  Check -->|否| Hold[保留原稿并交还]
  Check -->|是| Draft[A05 暂存与回读]
  Draft -->|不确定| Query[按原意图查询]
  Query -->|未能核实| Hold
  Query -->|确认存在| Verified[核实平台草稿]
  Draft -->|重新打开并比对| Verified
  Plan -.按需发现能力.-> Tools[A06 工具与权限]
  Tools -.只在指定目标操作.-> Control[A03 随时接管]
```

## 从同一份素材扩展到视频和多平台

```mermaid
flowchart LR
  Script[主稿与素材] --> Route{需要哪类画面}
  Route -->|本地素材| Render[B01 本地渲染]
  Route -->|后续专业编辑| Cut[B02 剪映可编辑工程]
  Route -->|后续生成镜头| Gen[B03 授权试一镜]
  Route -->|图解| Render
  Cut --> Timeline[B05 镜头与文稿联动]
  Gen -->|采用后| Timeline
  Render --> Timeline
  Script -.按需.-> Voice[B04 配音和字幕]
  Voice --> Timeline
  Timeline --> Preview[B06 竖屏与静音预览]
  Preview --> Versions[C01 平台版本]
  Script -->|仅图文| Versions
  Versions --> Local[首版分端保存或授权草稿交接]
  Versions -.后续排期.-> Schedule[D01 逐端确认与对账]
  Schedule --> Feedback[E01 反馈与下一期]
  Feedback -->|用户采纳| Script
```

## 从任务找到需求

下列为 05.1 专项依赖与历史 Issue 映射。A01、A02、A06 可分工，A03 先验隔离，A04 接通资料后再联测。A05 与 A07 一起决定 A 阶段放行。A-E2E 汇总证据，不另建产品界面。

| 需求及页面 | 用户路径 | GitHub |
| --- | --- | --- |
| [A01 · 创作](A01.md) | 发送目标 → 判断是否需要资料 → 检索或本地处理 → 制作 → 保存回读 → 继续改稿 | [#59](https://github.com/myjnathan/MediaDesk/issues/59) |
| [A02 · 网页](A02.md) | 打开侧栏 → 浏览 → 选段 → 核对引用范围 → 创作 → 从作品回到来源 | [#57](https://github.com/myjnathan/MediaDesk/issues/57) |
| [A03 · 外部操作](A03.md) | 选定窗口与任务 → 观察目标 → 执行一步 → 回读 → 继续或交还 | [#57](https://github.com/myjnathan/MediaDesk/issues/57) |
| [A04 · 图文](A04.md) | 查看各页与正文 → 选中一页 → 改稿 → 对比 → 保存版本 → 重开 | [#59](https://github.com/myjnathan/MediaDesk/issues/59) |
| [A05 · 草稿箱](A05.md) | 选择作品版本和账号 → 检查材料 → 暂存一次 → 关闭编辑页 → 重开草稿核对 | [#61](https://github.com/myjnathan/MediaDesk/issues/61) |
| [A06 · 工具中心](A06.md) | 提出任务 → 发现能力 → 查看可用方式 → 授权范围内准备 → 试调 → 继续原任务 | [#57](https://github.com/myjnathan/MediaDesk/issues/57) |
| [A07 · 记忆与数据](A07.md) | 确认账号 → 选择资料 → 隔离创作 → 验证后入库 → 查看或更正记忆 → 换账号复核 | [#58](https://github.com/myjnathan/MediaDesk/issues/58) |
| [B01 · 短片预览](B01.md) | 导入脚本与图片 → 生成样段 → 定点预览 → 导出 → 独立播放 | [#59](https://github.com/myjnathan/MediaDesk/issues/59) |
| [B02 · 剪映工程](B02.md) | 选择素材 → 预检剪映 → 自动粗剪 → 打开可编辑工程 → 替换一镜 → 重开导出 | [#50](https://github.com/myjnathan/MediaDesk/issues/50) |
| [B03 · 生成镜头](B03.md) | 选缺口 → 匹配制作方式 → 查看用量与外发范围 → 授权内试一镜 → 预览 → 采用或保留原镜 | [#50](https://github.com/myjnathan/MediaDesk/issues/50) |
| [B04 · 配音](B04.md) | 选段 → 改词或语速 → 局部试听 → 应用 → 重排时间 → 导出 | [#50](https://github.com/myjnathan/MediaDesk/issues/50) |
| [B05 · 镜头画布](B05.md) | 播放定位 → 按需展开画布 → 查看引用 → 修改 → 确认影响 → 局部重做 | [#50](https://github.com/myjnathan/MediaDesk/issues/50) |
| [B06 · 竖屏检查](B06.md) | 选择竖屏 → 看样帧 → 切换静音与平台遮罩 → 定位遮挡 → 局部调整 → 导出 | [#59](https://github.com/myjnathan/MediaDesk/issues/59) |
| [C01 · 平台版本](C01.md) | 选主稿 → 选平台与账号 → 分别预览 → 局部改稿 → 逐端检查 → 保存草稿 | [#50](https://github.com/myjnathan/MediaDesk/issues/50) |
| [D01 · 交付排期](D01.md) | 勾选目标 → 核对账号版本和时区 → 按授权执行 → 分端跟踪 → 对账与补救 | [#50](https://github.com/myjnathan/MediaDesk/issues/50) |
| [E01 · 运营复盘](E01.md) | 选账号和周期 → 查看可用数据 → 回到对应作品 → 采纳或忽略建议 → 建立下一期任务 | [#50](https://github.com/myjnathan/MediaDesk/issues/50) |
| [A-E2E · 全流程联测](A-E2E.md) | 授权取材 → 制作 → 修改第 2 页 → 重开 → 测试账号暂存 → 对账 | [#61](https://github.com/myjnathan/MediaDesk/issues/61) |
