# creator-search-relevance Specification

## Purpose

Keep wiki-backed research relevant to the user's topic, report an honest evidence gap when nothing matches, and allow deterministic isolated E2E checks without weakening the production endpoint.

## ADDED Requirements

### Requirement: 生产维基检索端点恒定，E2E 注入只接受受控回环基址

普通运行 SHALL 使用固定 `https://zh.wikipedia.org/w/api.php`，不得因存在 `MEDIADESK_E2E_WIKI_BASE_URL` 而改道。仅当 `MEDIADESK_E2E=1` 时 SHALL 接受无用户名/密码、无查询串、无片段且路径为空或 `/` 的 `http://127.0.0.1:端口` 或 `http://[::1]:端口` 基址，并固定把请求指向 `/w/api.php` 且携带 `action=query`、`list=search`、`format=json`、`srlimit=5`、`srsearch=<query>`。`MEDIADESK_E2E=1` 时基址缺失、空串、仅空白或带首尾空白也 SHALL 视为非法；任何非法覆盖 SHALL 在 fetch 前失败，并由检索层返回未核实资料/搜索失败，不得外发请求。

#### Scenario: 正常模式忽略测试覆盖

- **WHEN** `MEDIADESK_E2E` 不为 `1`，即使设置了回环测试基址，检索查询使用默认端点
- **THEN** 构造出的 URL 仍以 `https://zh.wikipedia.org/w/api.php` 开头并带完整查询参数

#### Scenario: 非法 E2E 覆盖零网络请求

- **WHEN** E2E 为 `1` 但基址为 HTTPS、非回环域名、含凭据、含路径/查询或不可解析
- **THEN** URL 构造抛错；`research("wiki", …)` 返回 `sources=[]` 与搜索失败说明，`fetch` 调用次数为 0

#### Scenario: E2E 未提供回环基址也失败关闭

- **WHEN** `MEDIADESK_E2E=1` 但测试基址未设置、为空串、仅空白或带首尾空白
- **THEN** URL 构造抛错，不回退到公网维基地址，检索层零 fetch

### Requirement: 维基检索相关性过滤与无结果资料缺口

维基来源 SHALL 按标题/摘要中的主题词评分过滤零分条目并按分数稳定排序；全部离题时 SHALL 返回空来源并明确提示“未找到相关资料”，不得输出离题标题、摘要或伪造引用。

#### Scenario: 四个候选只有一个相关且无离题

- **WHEN** 固定回环维基响应含离题条目、标题命中与摘要命中条目，用户在隔离 Electron 中经正式创作入口完成相关主题
- **THEN** 作品详情的“引用与追溯”仅显示相关来源，离题标题/摘要不出现

#### Scenario: 候选全部离题

- **WHEN** 固定回环维基响应只有与目标无关的条目，用户完成该主题
- **THEN** 作品详情显示“引用来源 0 条”“暂无外部引用来源。”与“维基百科 · 未找到相关资料”，无来源行、无双份通知、无 `[序号]` 残留且无离题标题

### Requirement: 同一生成任务相同查询不重复检索无结果主题

一个故事生成任务内，若预检索或前一次工具研究已为相同查询写入检索状态（即使来源为空），后续相同研究工具调用 SHALL 复用该状态，不得重复发出同一 HTTP 查询或重复追加相同无结果通知。

#### Scenario: 初检为空后跨查询返回仍复用

- **WHEN** 预检索查询 A“冷门火星取样返回”得到空来源与未找到通知，模型随后以查询 B“冷门木星取样返回”得到搜索失败，再以查询 A 调用 research
- **THEN** 回环维基服务对 A 只收到一次查询、对 B 收到一次查询；保存的通知中“维基百科 · 未找到相关资料”只出现一次，B 的失败说明独立保留，不因 B 覆盖缓存而重查 A
