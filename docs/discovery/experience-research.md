---
created: 2026-12-21
updated: 2026-12-21
---

# P5.7.1 · 个人 Agent 与专业创作软件交互索引

2026-12-21 · [已确认原则与体验取舍](../prd/experience-principles.md) · [P5 审查](../prd/p5-review.md)

以个人创作者从一份大纲制作双端图文、改稿、转视频与恢复交付为主线。下表前两列是公开资料，末列是 MediaDesk 的验证问题。官网介绍只能说明设计意图，帮助文档只能说明所述版本的行为。未登录竞品、未计时、无用户偏好或转化结论。本机 Today 中国版 1.31.0 仅核安装元数据，未把官网能力等同于安装版实测。

## 个人 Agent · 什么时候自动做，什么时候交还

| 编号 · 任务 | 一手资料与边界 | 对 MediaDesk 的验证问题 |
|---|---|---|
| UX01 · 主动帮助 | [Today 中国官网](https://todayai.cn/landing) · 围绕记忆、连接与主动帮助的产品主张，未说明误报率 | T06 没有新增价值时能否安静，建议能否说明关联依据 |
| UX02 · 重要动作 | [Meta Muse](https://muse.ai/) · 可介入浏览器、核准重要行动并查看记录。其隔离云端电脑不作为本地能力依据 | T05 接手一个步骤后能否交还，审核内容会不会误触发送 |
| UX03 · 长任务 | [Claude Cowork](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork) · 查看计划和进展，过程中引导。不同执行环境的持续运行条件不同 | T02 能否离开后找回当前成果与剩余任务 |
| UX04 · 插话 | [Codex Remote](https://developers.openai.com/blog/mastering-codex-remote-for-engineering) · 改变当前工作与排队后续工作分开，属工程场景 | T02 改受众立即生效，追加视频不抢当前稿 |
| UX05 · 长期委托 | [ChatGPT 定时任务](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) · 可查看、修改、暂停、删除任务 | T06 暂停长期任务与暂不提醒能否区分 |
| UX06 · 记忆范围 | [ChatGPT 临时聊天](https://help.openai.com/en/articles/8914046-temporary-chat-in-chatgpt) · 临时状态不创建或更新记忆，非文件删除承诺 | T03 这次例外是否误写入长期偏好 |
| UX07 · 简单入口 | [DeepSeek V3.1 发布说明](https://deepseek.com/en/news/deepseek-v3-1/) · 2025 年的显式模式开关，非现版界面证据 | T01 新人能否不选模式直接创作，有明确偏好者能否覆盖默认 |
| UX08 · 注意力 | [Linear Inbox](https://linear.app/docs/inbox) · 待处理通知可稍后提醒，借鉴任务管理，非创作效果证据 | T06 同一阻塞能否只处理一次 |

## 专业创作 · 怎样修改局部、理解影响并撤销

| 编号 · 任务 | 一手资料与边界 | 对 MediaDesk 的验证问题 |
|---|---|---|
| UX09 · 选区与版本 | [ChatGPT Canvas 发布介绍](https://openai.com/index/introducing-canvas/) · 指定段落、直接编辑、恢复版本，历史设计案例 | T03 一句话能否仅改选中段落 |
| UX10 · 上下文 | [Notion Agent](https://www.notion.com/help/notion-agent) · 当前页、选中块与 @ 指定资料，默认上下文需要匹配权限 | T01 浏览资料与明确引用能否区分 |
| UX11 · 资料说明 | [Obsidian Properties](https://help.obsidian.md/properties) · 结构化属性记录文字、链接等信息，不能证明视频已解析 | T01 手写说明与已核实原件能否区分 |
| UX12 · 就地工具 | [Photoshop 桌面版](https://helpx.adobe.com/photoshop/desktop/get-started/learn-the-basics/boost-workflows-with-the-contextual-task-bar.html) · 按操作情境呈现相关工具 | T03 不开设置能否找到替换、锁定和撤销 |
| UX13 · 可编辑性 | [Canva Magic Layers](https://www.canva.com/magic-layers/) · 从扁平设计恢复可编辑布局，宣传页未证实还原精度 | T03 原生图层与推断区域能否区分，原件是否保留 |
| UX14 · 文本剪辑 | [Descript](https://help.descript.com/script-editing/search-in-script-tool) · Ignore 保留划线文本并移除对应媒体，另有保留空隙的操作 | T04 删字幕、删镜头、保留停顿能否分别预期 |
| UX15 · 字幕 | [剪映专业版](https://www.jianying.com/web/professional) · 官方介绍智能字幕，未验证具体桌面版本的工程互通 | T04 自动字幕能否定位和修正专名 |
| UX16 · 批量边界 | [CapCut 帮助](https://www.capcut.com/help/batch-edit-text) · 文档所述新增文本的位置、样式与大小存在批量编辑限制，不能外推国内剪映 | T04 用户能否预知哪些手改不随整组变化 |
| UX17 · 媒体联动 | [Final Cut Pro](https://support.apple.com/guide/final-cut-pro/arrange-clips-in-the-timeline-verc147f195/12.4/mac/26.6) · 主故事线与连接片段有不同关系 | T04 调整口播后能否识别需移位的画面和音轨 |
| UX18 · 分发 | [Buffer](https://support.buffer.com/en-us/articles/scheduling-posts-4Qdld7giAZ) · 同一内容起稿后按渠道单独编辑，复用 [CQ67–80](content-quality.md#delivery) | T05 一端失败后能否保留另一端结果 |

**复核方式**　产品能力、平台政策或术语变化时回到对应条目，记下适用版本和差异，再检查相关 T 编号。外部能力不能增加作品授权。技术选型和渠道权限继续查 CQ 索引。
