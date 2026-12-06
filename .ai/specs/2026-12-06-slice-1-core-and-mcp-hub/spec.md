# Spec (Gate 1): 核心多端解耦架构与外部 MCP 文案接入（Slice 1）

- Date: 2026-12-06
- Branch (Planned): `feat/slice-1-core-and-mcp-hub`
- Status: approved (Gate 1 已通过；Pull-Only 外部 MCP 已确认)

## 1. 目标与非目标
- **目标**：
  1. 抽离出 100% 不依赖 Electron 的 `packages/core`（含跨平台 `StorageDriver`、AES-256-GCM 凭证仓、`SubagentCoordinator`、`MediaDeskRuntime` 统一门面），使 **macOS、Windows、iPhone 客户端、DSH 插件** 共用同一套领域核心。
  2. 在 `packages/core/src/mcp-client/` 实现标准 **External MCP Client Hub**（支持 `stdio` 子进程与 `http` JSON-RPC 2.0），内置 **Notion MCP** 与 **Google Docs MCP** 预置模板，以及单向拉取文案接口 `McpContentSource`（只拉取资料，不做回写）。
  3. 提供 `packages/server`（无头 REST + `/mcp` Server + 配对 Token 鉴权，供 iPhone 客户端、CLI 与自动化工具连接）与 `packages/dsh-plugin`（DeepSeek Harness 标准插件适配层）及 `apps/mobile-ios`（iPhone 客户端强类型 API SDK 契约）。
- **非目标（Out of Scope for Slice 1）**：
  - 本切片**不**向外部 Notion / Google Docs 回写或修改原文档（严格单向只读拉取）；
  - 本切片**不**重构前端页面 UI（UI 重构留待 Slice 2）；
  - 本切片**不**实现真机扫码抓包（留待 Slice 4）；
  - 不在 `packages/core` 引入原生 C++ 依赖（如 `better-sqlite3`），确保 macOS / Windows / CI 零编译障碍。

## 2. 接口与模块契约
- `packages/core/src/storage/storage-driver.ts`：`StorageDriver` 接口（`readJson/writeJson/readText/writeText/exists`）+ 跨平台原子文件驱动（基于 `MEDIADESK_DATA_DIR` 或 OS 标准目录）+ 内存驱动。
- `packages/core/src/mcp-client/`:
  - `McpServerConfig`（`id`, `name`, `transport: "stdio" | "http"`, `command/args` 或 `url`, `vaultKeyId`）
  - `McpClientManager`：`registerServer`, `listServers`（脱敏不暴露密钥）, `listTools`, `callTool`, `fetchDocumentAsDraft`（严格只读拉取转草稿，不含回写接口）。
  - `presets.ts`：`notion` 与 `google-docs` 预置模板（标准 MCP 工具名映射与字段适配）。
- `packages/server/src/index.ts`：默认绑定 `127.0.0.1`，开启配对模式后校验 `X-MediaDesk-Pair-Token`（供 iPhone 访问简报、子代理与草稿箱）。
- `packages/dsh-plugin/src/index.ts`：导出 DSH 插件清单（`manifest`）与 4 个核心工具处理器（`mediadesk_sync`, `mediadesk_import_mcp`, `mediadesk_briefing`, `mediadesk_push_draft`）。
- `apps/mobile-ios/src/client.ts`：强类型 iPhone 客户端 SDK（配对连接、拉取简报、查看/触发子代理、确认推草稿）。

## 3. 可自动验证的验收用例（至少 5 条）
1. **零 Electron 耦合边界**：`packages/core` 在纯 Node 24 与 `scripts/check-erasable.mjs` 下无任何 `electron` 引用且通过 `tsc --noEmit`。
2. **跨平台路径与持久化**：使用自定义临时目录（含空格与 Windows/POSIX 风格路径）写入、重启重读 `StorageDriver` 与 `STYLE.md` 一致无损。
3. **外部 MCP Client（stdio & HTTP 模拟）**：可连接本地 Mock `stdio` MCP 与 Mock `http` MCP，成功拉取 Notion / Google Docs 测试文档转为标准草稿，且在报错/列表中绝不泄露注入的 Token。
4. **iPhone 配对鉴权边界**：`packages/server` 开启远程/局域网模式时，无配对 Token 返回 `401`，携带正确配对 Token 可正常拉取简报与触发子代理。
5. **DSH 插件适配器闭环**：调用 `packages/dsh-plugin` 的工具入口能直接驱动 `MediaDeskRuntime` 并与现有 86 个测试兼容全绿。
