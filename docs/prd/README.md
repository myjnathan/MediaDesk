# MediaDesk 产品需求地图

一位创作者从一句目标开始，在同一份作品上取材、编辑、交付并复盘。**判断是否完成，看用户回来后能否继续使用最后核实的版本。**

[运行交互原型](prototype.html) · [跨模块约定与验收](rules.md) · [全流程联测](A-E2E.md) · [通用 Loop 与角色安排](../factory/agents/loop.md)

原型需在本机打开同目录的 `prototype.html`，无需安装依赖。GitHub 阅读者可直接查看下列流程图和各页交互表。所有示例均为设计演练，未连接模型、账号或平台。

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
  Route -->|实拍| Cut[B02 剪映可编辑工程]
  Route -->|生成| Gen[B03 授权试一镜]
  Route -->|图解| Render[B01 本地渲染]
  Cut --> Timeline[B05 镜头与文稿联动]
  Gen -->|采用后| Timeline
  Render --> Timeline
  Script --> Voice[B04 配音和字幕]
  Voice --> Timeline
  Timeline --> Preview[B06 竖屏与静音预览]
  Preview --> Versions[C01 平台版本]
  Script -->|仅图文| Versions
  Versions --> Schedule[D01 逐端确认与对账]
  Schedule --> Feedback[E01 反馈与下一期]
  Feedback -->|用户采纳| Script
```

## 从任务找到需求

按交付依赖推进。A01、A02、A06 可分工，A03 先验隔离，A04 接通资料后再联测。A05 与 A07 一起决定 A 阶段放行。A-E2E 汇总证据，不另建产品界面。

| 需求及页面 | 用户路径 | GitHub |
| --- | --- | --- |
| [A01 · 创作](A01.md) | 发送目标 → 判断是否需要资料 → 检索或本地处理 → 制作 → 保存回读 → 继续改稿 | [#4](https://github.com/myjnathan/MediaDesk/issues/4) |
| [A02 · 网页](A02.md) | 打开侧栏 → 浏览 → 选段 → 核对引用范围 → 创作 → 从作品回到来源 | [#5](https://github.com/myjnathan/MediaDesk/issues/5) |
| [A03 · 外部操作](A03.md) | 选定窗口与任务 → 观察目标 → 执行一步 → 回读 → 继续或交还 | [#6](https://github.com/myjnathan/MediaDesk/issues/6) |
| [A04 · 图文](A04.md) | 查看四页与正文 → 选中一页 → 改稿 → 对比 → 保存版本 → 重开 | [#7](https://github.com/myjnathan/MediaDesk/issues/7) |
| [A05 · 草稿箱](A05.md) | 选择作品版本和账号 → 检查材料 → 暂存一次 → 关闭编辑页 → 重开草稿核对 | [#8](https://github.com/myjnathan/MediaDesk/issues/8) |
| [A06 · 工具中心](A06.md) | 提出任务 → 发现能力 → 查看可用方式 → 授权范围内准备 → 试调 → 继续原任务 | [#9](https://github.com/myjnathan/MediaDesk/issues/9) |
| [A07 · 记忆与数据](A07.md) | 确认账号 → 选择资料 → 隔离创作 → 验证后入库 → 查看或更正记忆 → 换账号复核 | [#10](https://github.com/myjnathan/MediaDesk/issues/10) |
| [B01 · 短片预览](B01.md) | 导入脚本与图片 → 生成样段 → 定点预览 → 导出 → 独立播放 | [#11](https://github.com/myjnathan/MediaDesk/issues/11) |
| [B02 · 剪映工程](B02.md) | 选择素材 → 预检剪映 → 自动粗剪 → 打开可编辑工程 → 替换一镜 → 重开导出 | [#12](https://github.com/myjnathan/MediaDesk/issues/12) |
| [B03 · 生成镜头](B03.md) | 选缺口 → 匹配制作方式 → 查看用量与外发范围 → 授权内试一镜 → 预览 → 采用或保留原镜 | [#13](https://github.com/myjnathan/MediaDesk/issues/13) |
| [B04 · 配音](B04.md) | 选段 → 改词或语速 → 局部试听 → 应用 → 重排时间 → 导出 | [#14](https://github.com/myjnathan/MediaDesk/issues/14) |
| [B05 · 镜头画布](B05.md) | 播放定位 → 按需展开画布 → 查看引用 → 修改 → 确认影响 → 局部重做 | [#15](https://github.com/myjnathan/MediaDesk/issues/15) |
| [B06 · 竖屏检查](B06.md) | 选择竖屏 → 看样帧 → 切换静音与平台遮罩 → 定位遮挡 → 局部调整 → 导出 | [#16](https://github.com/myjnathan/MediaDesk/issues/16) |
| [C01 · 平台版本](C01.md) | 选主稿 → 选平台与账号 → 分别预览 → 局部改稿 → 逐端检查 → 保存草稿 | [#17](https://github.com/myjnathan/MediaDesk/issues/17) |
| [D01 · 交付排期](D01.md) | 勾选目标 → 核对账号版本和时区 → 按授权执行 → 分端跟踪 → 对账与补救 | [#18](https://github.com/myjnathan/MediaDesk/issues/18) |
| [E01 · 运营复盘](E01.md) | 选账号和周期 → 查看可用数据 → 回到对应作品 → 采纳或忽略建议 → 建立下一期任务 | [#19](https://github.com/myjnathan/MediaDesk/issues/19) |
| [A-E2E · 全流程联测](A-E2E.md) | 授权取材 → 制作 → 修改第 2 页 → 重开 → 测试账号暂存 → 对账 | [#32](https://github.com/myjnathan/MediaDesk/issues/32) |
