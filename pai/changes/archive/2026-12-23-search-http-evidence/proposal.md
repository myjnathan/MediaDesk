# Change: 补齐 F20 隔离搜索 HTTP 注入的真实 Electron 证据

## Why

F20 维基检索相关性过滤此前只有 L1 纯 Node 证据；现有本地模型桩没有可控制的搜索 HTTP 响应，无法从真实作品详情入口核对相关来源展示、无结果资料缺口与离线边界。需要让隔离 E2E 能把维基请求指向仅在 `MEDIADESK_E2E=1` 下允许的回环 HTTP 测试服务，同时保证正常构建仍访问原有固定端点且非法覆盖不发起网络请求。

## What Changes

- `creator-search.ts` 提取 `wikiSearchUrl`：非 E2E 始终访问 `https://zh.wikipedia.org/w/api.php`；只有 E2E 开关为 `1` 才读取 `MEDIADESK_E2E_WIKI_BASE_URL`，仅接受无凭据、无查询/片段的 `http://127.0.0.1:PORT` 或 `http://[::1]:PORT` 基址并固定请求 `/w/api.php`。E2E=1 时缺失/空白/带首尾空白的基址也失败关闭，不回退公网。
- `story-bilingual.ts` 在一次故事生成内按已检索查询集合复用每次查询结果（包括 sources 为空的结论），即使中间查询 B 覆盖最近查询状态，后续再次查询 A 也不重发 HTTP 或重复追加 A 的通知。
- 新增 `scripts/smoke-search-relevance.mjs`：隔离 Electron 同时运行回环固定维基响应服务与本地模型样本，经真实界面提交相关/全离题两题，打开作品详情断言来源区、无结果说明、无双通知、无离题或引用编号残留，并查看 1280×840 截图。
- L1 补充回环策略正反例与非法覆盖零 fetch 断言；接入 `scripts/smoke-e2e.sh`。

## Capabilities

### New Capabilities
- `creator-search-relevance`: 维基检索按主题过滤离题条目；无相关结果时明确说明资料缺口；隔离测试 HTTP 入口受 E2E 开关与回环限制。

### Modified Capabilities

## Impact

影响 `apps/desktop/src/main/creator-search.ts`、`story-bilingual.ts`、`tests/creator-search-relevance.test.ts`、`docs/prd/flows.md` F20，新增一个隔离 E2E 脚本。不改变真实生产搜索地址、模型 API、平台账号、公开发布或验收等级；本地模型样本只驱动 UI，不冒充真实公网检索或真实模型质量。
