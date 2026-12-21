# GitHub 源码证据表

[返回研究总览](README.md) · 2026-12-21 · GitHub REST 仓库元数据、默认分支提交、源码树、指定提交的文件和 latest release。下表均未标记 archived。源码列固定在本次观察的 HEAD，发布日期与源码提交日期分别列出，二者可能不同。未执行这些项目的代码、未测试二进制、未复制实现。

入选依据是能查到的维护轨迹、发布记录与可读实现。关注数只反映社区关注，不证明可靠性。许可证为仓库元数据初筛，复用时按具体版本、子目录和依赖另核对。AGPL 项目本轮仅研究行为。没有据此批准引入依赖。

| 项目与固定源码 | 提交日期 | 发布记录 | Stars 快照 | 许可标记 | 实际阅读位置与启发 |
|---|---|---|---:|---|---|
| [laurent22/joplin](https://github.com/laurent22/joplin/blob/0b4760707d2241469a8615702147055ae7f5b9ba/packages/lib/services/search/SearchEngine.ts#L862-L877) | 2026-12-20 | [v3.7.24](https://github.com/laurent22/joplin/releases/tag/v3.7.24) · 2026-11-19 | 57,724 | [AGPL-3.0-or-later，有目录例外](https://github.com/laurent22/joplin/blob/0b4760707d2241469a8615702147055ae7f5b9ba/LICENSE) | 区分基本、语义和全文检索分支，参考查询路由 |
| [tobi/qmd](https://github.com/tobi/qmd/blob/efce8a2f0e4a4e0a7de00757e1dd4c786691d779/src/store.ts#L940-L946) | 2026-12-19 | [v2.9.0](https://github.com/tobi/qmd/releases/tag/v2.9.0) · 2026-11-18 | 32,162 | MIT | CJK 字符拆分。另见同文件 6063 行的候选排名融合 |
| [asg017/sqlite-vec](https://github.com/asg017/sqlite-vec/blob/04d28bd21773981e2d266bbf6aa4efbd011eb4f6/sqlite-vec.c#L3483-L3511) | 2026-05-18 | [v0.1.9](https://github.com/asg017/sqlite-vec/releases/tag/v0.1.9) · 2026-03-31 | 8,315 | [两份许可文件，需复核](https://github.com/asg017/sqlite-vec/tree/04d28bd21773981e2d266bbf6aa4efbd011eb4f6) | 向量表中的分区字段。扩展仍处于 1.0 前，单列试验 |
| [getzep/graphiti](https://github.com/getzep/graphiti/blob/4c32cfe993c1d9ef8f07ffa283b00cb65cec7985/graphiti_core/edges.py#L84-L104) | 2026-12-19 | [v1.0.1](https://github.com/getzep/graphiti/releases/tag/v1.0.1) · 2026-12-17 | 33,695 | Apache-2.0 | 区分事实失效与记录过期，保留时间语境 |
| [karakeep-app/karakeep](https://github.com/karakeep-app/karakeep/blob/27bf814dad41e572550b4d0deb9aaaab37f6d0d6/packages/trpc/models/feeds.service.ts#L25-L50) | 2026-12-14 | [v0.36.0](https://github.com/karakeep-app/karakeep/releases/tag/v0.36.0) · 2026-12-06 | 31,333 | AGPL-3.0 | 先核对订阅所有者，新增时检查来源数量 |
| [syncthing/syncthing](https://github.com/syncthing/syncthing/blob/1a60455727c708bf50b36a4355044c8c6ce11884/lib/watchaggregator/aggregator.go#L142-L201) | 2026-12-19 | [v2.2.0](https://github.com/syncthing/syncthing/releases/tag/v2.2.0) · 2026-12-08 | 91,904 | MPL-2.0 | 文件监控事件聚合，避免同一次保存反复触发 |
| [mozilla/readability](https://github.com/mozilla/readability/blob/ab4027a8b37669745016869a37a504727992b2ba/Readability.js#L2789-L2804) | 2026-07-09 | [标签 0.6.0](https://github.com/mozilla/readability/tree/0.6.0)，未取得 latest release | 11,587 | Apache-2.0 | 从 DOM 提取正文、署名、站点和发布时间等字段 |
| [FreshRSS/FreshRSS](https://github.com/FreshRSS/FreshRSS/blob/6759b7531c813790d1807c7e50951feebe11299f/app/Models/Feed.php#L750-L769) | 2026-12-20 | [1.31.0](https://github.com/FreshRSS/FreshRSS/releases/tag/1.31.0) · 2026-11-23 | 16,823 | AGPL-3.0 | 针对不可靠的来源标识可改用链接或组合字段判重 |
| [DIYgod/RSSHub](https://github.com/DIYgod/RSSHub/blob/509eb65a20186909f4372fa7cc7ec3772fcb7546/lib/routes/wechat/mp.ts#L8-L26) | 2026-12-20 | [v2026.12.20-8900.gb396fa7](https://github.com/DIYgod/RSSHub/releases/tag/v2026.12.20-8900.gb396fa7) · 2026-12-20 | 47,731 | AGPL-3.0 | 微信公众号特定首页模板路由，标记反爬风险，不能外推私人收藏 |
| [dgtlmoon/changedetection.io](https://github.com/dgtlmoon/changedetection.io/blob/4c0c96be3da19d62f7ddf1facc62174c9a3e3e76/changedetectionio/processors/text_json_diff/processor.py#L609-L655) | 2026-12-20 | [0.71.4](https://github.com/dgtlmoon/changedetection.io/releases/tag/0.71.4) · 2026-12-17 | 36,550 | Apache-2.0 | 先忽略无效变化，再处理触发条件 |
| [prometheus/alertmanager](https://github.com/prometheus/alertmanager/blob/448acfea2e7a9ac15e4b2d678a7e5e6e552e1700/notify/dedup_stage.go#L50-L94) | 2026-12-19 | [v0.35.1](https://github.com/prometheus/alertmanager/releases/tag/v0.35.1) · 2026-11-24 | 8,758 | Apache-2.0 | 对照历史发送记录决定通知。原有重复间隔逻辑不直接沿用 |
| [langchain-ai/langgraph](https://github.com/langchain-ai/langgraph/blob/88bcebd3ffcc98d1ddc0ec80ce65283b8f43e99e/libs/checkpoint/langgraph/checkpoint/base/__init__.py#L285-L330) | 2026-12-19 | [1.3.5](https://github.com/langchain-ai/langgraph/releases/tag/1.3.5) · 2026-12-18 | 46,554 | MIT | 保存与列举检查点。仅代表执行状态可记录，不保证外部操作只发生一次 |

## 怎样使用这些证据

- 直接适配候选仅表示值得做小实验。例如 Readability 处理已授权网页正文，但内容不完整、图片说明与表格丢失时仍需原文回查。
- Joplin、QMD、Graphiti、Karakeep、Syncthing、FreshRSS、RSSHub、changedetection.io、Alertmanager、LangGraph 用作机制对照。不能从一段源码推断整套产品符合本项目要求。
- sqlite-vec 是补充比较项。[上游说明](https://github.com/asg017/sqlite-vec) 提醒接口可能变更。不能因为装入 SQLite 方便就省略 Electron、签名、升级、模型下载和卸载验证。
