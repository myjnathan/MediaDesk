# Tasks (Gate 1): 核心多端解耦架构与外部 MCP 文案接入

- Spec: `./spec.md`
- 状态：已完成 Claude Code 编码、`./scripts/verify.sh`（118/118 + `tsc`）、独立只读 Reviewer 审批与最终验收。

- [x] Task 1: 搭建 `packages/core` 跨平台 `StorageDriver` 与 `LocalCredentialVault` 解耦测试（Red → Green）
- [x] Task 2: 实现 `packages/core/src/mcp-client/`（`stdio` + `http` 传输、Notion/Google Docs 预设、`McpContentSource`）及防泄密测试
- [x] Task 3: 实现 `packages/core/src/subagents/`（进程内 `SubagentCoordinator`）与 `MediaDeskRuntime` 统一门面
- [x] Task 4: 抽离并升级 `packages/server`（含 iPhone 配对鉴权）与 `apps/mobile-ios` 强类型 SDK 契约测试
- [x] Task 5: 实现 `packages/dsh-plugin` 标准插件适配层并将 `apps/desktop` 接入 `packages/core`
- [x] Task 6: 全量运行 `./scripts/verify.sh`（Lint + `tsc` + 全量测试 + 密钥扫描）并通过独立只读 Anti-Slop Review
