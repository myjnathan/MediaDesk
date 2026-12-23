# Tasks

- [x] 5.1 先写 F20 L2/L3 隔离入口与回环限制反例，确认红灯
- [x] 5.2 实现受控回环 wiki URL 并验证非法覆盖零 fetch
- [x] 5.3 搭建真实 Electron 搜索 E2E，覆盖相关过滤与资料缺口
- [x] 5.4 修复无结果重复查询/重复通知并回归宽屏视觉与完整 verify
- [x] 5.5 独立只读复核问题关闭并归档

验收证据（2026-12-23）：L1 先见 `wikiSearchUrl` 缺失导出红灯；实现后 `tests/creator-search-relevance.test.ts` 7/7，含非 E2E 忽略覆盖、回环 HTTP/IPv6 基址、凭据/路径/查询/非回环/解析失败拒绝、E2E 缺失/空/空白/首尾空白拒绝及 `research` 非法覆盖零 fetch。`scripts/smoke-search-relevance.mjs` 在隔离 Electron 用回环固定 wiki HTTP + 本地模型样本驱动真实创作/作品详情：相关配方只显示量子计算/科普文章；A→B(503)→A 查询只发 3 次（A/B 各一次），A 未找到通知仅一条、B 独立失败说明保留，gap 界面无伪造来源/引用编号；1280×840 截图已核对滚动到底部的来源/缺口不被 sticky footer 遮挡。独立只读复核发现“E2E 缺失基址回退公网”和“单槽缓存 A→B→A 重查”两项缺陷，已修复并复核关闭。完整 `./scripts/verify.sh` 8/8（181 tests：180 pass、1 既有真实模型显式 skip）。仅证明回环固定响应与本地模型样本，不证明真实公网或真实模型质量。
