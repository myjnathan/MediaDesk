# Tasks (Gate 1): MCP 配置中心 + 公众号剪贴板 / 小红书 3:4 批量导出

- Spec: `./spec.md`
- Rule: 每步严格 **RED（先写失败测试）→ GREEN（最小实现）→ VERIFY（该文件测试 + `npm run lint`）**；同一时刻只推进一个任务。
- Rule: 零新增依赖；TS 仅可擦除语法；`packages/core` 零 `electron`；renderer 仅 `textContent`/`createElement`；不联网、不启动 GUI、不读真实 secret。
- Rule: 所有颜色只来自 `design-tokens.css`；`packages/core/src/studio`、`packages/core/src/mcp-client`、`apps/desktop/src/main` 不得出现裸色。

- [x] Task 0: 记录基线
  - RED: 无。
  - GREEN: 记录当前 `npm test` 实际通过数、`npm run lint`、`npm run typecheck`、`npm run build`、IPC 26 channel / 25 错误码基线；确认 `git status` 无意外 dirty 文件。
  - VERIFY: 四条命令退出码 0；把实际数字写入完成记录。

- [x] Task 1: MCP 导入 Schema 与 Secret 脱敏（core）
  - RED: 新建 `tests/mcp-config-center.test.ts`：`mcpServers` map 与数组解析；`type` 缺省推断；非法 id/URL/command 整批拒绝；`isSensitiveField` 命中 `Authorization`/`*TOKEN*`/`*KEY*`/`*SECRET*`/`*COOKIE*`/`PASSWORD`；`protectConfigSecrets` 写入 `${vault:mcp:<id>:<field>}` 且 Vault 保留原值；`resolveConfigSecrets` 缺失 key 抛 `missing_credential`；序列化后不含原值。
  - GREEN: 新建 `packages/core/src/mcp-client/config.ts`（§3.2 全部导出）；类型扩展 `types.ts`（transport 四值、`credentialPreview`）。
  - VERIFY: `node --test tests/mcp-config-center.test.ts && npm run lint`。

- [x] Task 2: Manager upsert / 持久化视图 / 占位符握手
  - RED: 同文件：`upsertServer` 替换已存在 server 并关闭旧 transport；`removeServer`；`listConfigs` 只含占位符；连接时解析 env/headers；既有 `vaultKeyId`/`tokenEnv` 路径不回退；summary 不含原值/命令/env。
  - GREEN: 扩展 `manager.ts`：`upsertServer/removeServer/listConfigs`，`#connect` 前 `resolveConfigSecrets`；`index.ts` 导出。
  - VERIFY: `node --test tests/mcp-config-center.test.ts tests/mcp-client.test.ts && npm run lint`。

- [x] Task 3: Pull-Only 白名单
  - RED: 同文件：`tools/list` 返回 `enabled`；命中 `create/write/update/delete/append/patch/move/archive/share/remove`（含 `notion_create_page` 命名空间）为 `false`；`callTool` 对写入工具抛 `pull_only_blocked` 且 fake server 0 次收到该调用；只读工具正常。
  - GREEN: 新建 `pull-only.ts`；`manager.listTools` 计算并缓存描述；`manager.callTool` 发送前拦截。
  - VERIFY: `node --test tests/mcp-config-center.test.ts && npm run lint`。

- [x] Task 4: Test Connection（10s）
  - RED: 同文件：成功 `connected + toolCount`；HTTP 401 → `auth_failed`；ENOENT → `spawn_failed`；注入 `testTimeoutMs: 50` 的挂起服务器 → `timeout`；结果字符串不含 token/env/header；临时 transport 在 `finally` 关闭。
  - GREEN: `manager.testConnection`；`errors.ts` 为 HTTP 状态/超时/启动失败保留可映射 code；`McpConnectionTestResult` 类型。
  - VERIFY: `node --test tests/mcp-config-center.test.ts && npm run lint`。

- [x] Task 5: SSE / streamableHttp 传输
  - RED: 同文件：本地 HTTP server 测试 legacy SSE（`endpoint` 事件 + `message` 响应）可完成 `initialize`/`tools/list`；`streamableHttp` 响应为 `text/event-stream` 时解析首个匹配 id；错误信息脱敏；超时/关闭拒绝 pending。
  - GREEN: `transports.ts` 新增 `SseMcpTransport`；`HttpMcpTransport` 支持 SSE 响应体；`createMcpTransport` 按四值分派。
  - VERIFY: `node --test tests/mcp-config-center.test.ts tests/mcp-client.test.ts && npm run lint`。

- [x] Task 6: 预设与配置持久化（service 层）
  - RED: 同文件：四个预设字段/transport/secret 标记正确；`createDesktopServices` 启动兼容数组与 `{mcpServers}`；`protectConfigSecrets → serializeMcpServers → parseMcpServersDocument` 往返只含占位符；用同一 Vault 重建 manager 后可解析。
  - GREEN: 新建 `server-presets.ts`；`main/index.ts` 改用 `parseMcpServersDocument` 读取，并暴露 `persistMcpConfigs(dataDir, configs)` 写 `mcp-servers.json`。
  - VERIFY: `node --test tests/mcp-config-center.test.ts tests/electron-ipc.test.ts && npm run lint`。

- [x] Task 7: MCP IPC 与错误码
  - RED: `tests/electron-ipc.test.ts`：channel 26 → 35，列出 6 个新 MCP channel；错误码 25 → 31，列出 `MCP_INVALID_JSON`/`MCP_UNKNOWN_SERVER`/`MCP_SECRET_MISSING`；handler 校验 payload、未知 id、非法 JSON、无 MCP 依赖；响应 JSON 无秘密。
  - GREEN: 扩展 `ipc-contract.ts`、`main/index.ts` 六个 handler；`DesktopIpcDependencies` 增 `mcpStore`/`dataDir`（可选）。
  - VERIFY: `node --test tests/electron-ipc.test.ts && npm run lint`。

- [x] Task 8: MCP 抽屉 UI
  - RED: `tests/renderer-shell.test.ts`：`#mcp-drawer`、`#btn-open-mcp-workshop`、`#btn-open-mcp-accounts`、`#mcp-json-input`、`#btn-mcp-import-json`、`#mcp-preset-list`、`#mcp-preset-form`、`#mcp-server-list`、`#mcp-tool-list`；静态断言无 `innerHTML`/`eval`/内联 style/script；`ui-state.mjs` 纯函数渲染 server/tool 行时写入 `已配置`、`enabled:false` 灰态与 Pull-Only 文案；`mcp:` channel 在白名单。
  - GREEN: 扩展 `index.html`、`app.mjs`、`ui-state.mjs`、`styles.css`（仅 token）。
  - VERIFY: `node --test tests/renderer-shell.test.ts && npm run lint`。

- [x] Task 9: 桌面 Vault 持久化（MCP secret 跨重启）
  - RED: `tests/electron-ipc.test.ts`：`vault-bootstrap` 优先 `CREATORHUB_VAULT_PASSPHRASE`；safeStorage 可用时生成/读取加密 passphrase 文件（注入 fake），不可用时 session-only 且不崩；`vault:set` 与 MCP 保存后调用 `flush`（fake driver 断言）。
  - GREEN: 新建 `vault-bootstrap.ts`；`createDesktopServices` 接受注入 vault；`launchDesktopApp` 异步 provision；写入后 flush。
  - VERIFY: `node --test tests/electron-ipc.test.ts tests/storage-and-vault.test.ts && npm run lint`。

- [x] Task 10: 公众号全量内联编译 + 图片扫描
  - RED: `tests/studio-export.test.ts`：所有块/内联标签含 `style="`，无 `<link`/`<style`/`class=`；原始 HTML 被转义；https 图片生成 `<img`；`./x.png`/`http://x`/`file://x` 生成占位；`scanMarkdownImages` 分类正确；`runGuardrail` 产生 `IMAGE_UNRESOLVED` warn 且 `ok` 不变；编译与 Guardrail 使用同一扫描结果。
  - GREEN: 新建 `images.ts`；扩展 `wechat-theme.ts`（`compileWechatHtml`、`text`、`warnings`、内联样式图片/链接/强调/代码）与 `guardrail.ts`。
  - VERIFY: `node --test tests/studio-export.test.ts tests/studio-core.test.ts && npm run lint`。

- [x] Task 11: 卡片 cover/body + 1x/2x
  - RED: 同文件：默认 1x 仍 1080×1440；scale 2 为 2160×2880；首页 `kind:"cover"` 且无页码，body 含 `${index+1} / total`；cover 副标题/主题角标；字号与页尺寸随 scale 等比；三主题 token 生效；仅 `--studio-*` 颜色。
  - GREEN: 扩展 `card-renderer.ts`：`CardPage` 增 `kind/scale/subtitle`，`buildCardPages` 接收 `scale`，`renderCardPageHtml` 使用 page 尺寸与 scale。
  - VERIFY: `node --test tests/studio-export.test.ts tests/studio-core.test.ts && npm run lint`。

- [x] Task 12: 纯 Node ZIP writer
  - RED: 同文件：`createZipArchive` 输出 `PK\x03\x04`、中央目录、EOCD；store method 0；UTF-8 flag；CRC-32、长度、文件名正确；空名/`..`/绝对路径/重复名拒绝；空数组合法；`decodePngDataUrl` 解出原始字节。
  - GREEN: 新建 `zip.ts`、`export.ts`（slug/文件名/PNG 解码）。
  - VERIFY: `node --test tests/studio-export.test.ts && npm run lint`。

- [x] Task 13: 剪贴板与导出 IPC
  - RED: `tests/electron-ipc.test.ts`：channel 35 / 错误码 31；`studio:copy-wechat` 调 fake clipboard 一次且 `{html,text}` 正确，无 clipboard → `CLIPBOARD_UNAVAILABLE`；`studio:export-cards` PNG 写 `01-<slug>.png`…、ZIP 单文件、取消零写入、超 200 页 `EXPORT_FAILED`；`studio:reveal-export` allowlist 外 `PATH_NOT_ALLOWED`。
  - GREEN: 扩展 `studio.ts` 三个 handler 与可选依赖；`main/index.ts` 接线；`launchDesktopApp` 注入 Electron `clipboard`/`dialog`/`shell`。
  - VERIFY: `node --test tests/electron-ipc.test.ts tests/studio-export.test.ts && npm run lint`。

- [x] Task 14: 导出/剪贴板 UI
  - RED: `tests/renderer-shell.test.ts`：`#card-scale`、`#btn-export-png`、`#btn-export-zip`、`#btn-open-export`、`#export-status`、`#btn-copy-wechat-rich`；`btn-copy-wechat` 源码按钮保留；静态断言无发布入口/无 `innerHTML`；`studio:` 新 channel 在白名单。
  - GREEN: 扩展 `index.html`、`app.mjs`、`ui-state.mjs`、`styles.css`（仅 token）；错误中文映射。
  - VERIFY: `node --test tests/renderer-shell.test.ts && npm run lint`。

- [x] Task 15: 全量门禁、独立复核
  - RED: 无。
  - GREEN: 对照 Spec §7 逐条执行六项验收；`npm run build` 后如可启动 Electron，人工验证抽屉导入/测试连接/工具灰态、带样式复制、1x/2x PNG/ZIP 导出与打开目录；否则明确标注视觉证据未采集。
  - VERIFY: `npm run lint && npm run typecheck && npm test && npm run build && ./scripts/verify.sh` 全部退出码 0；报告测试数量、channel/错误码计数、无新增依赖、secret 扫描无命中；在全新只读上下文完成 Gate 1.5 Anti-Slop Review。

## Completion Evidence（实现后填写）

- `npm test`：280 passing / 0 failing（含 `mcp-config-center`、`studio-export`、`electron-ipc`、`renderer-shell`）
- `npm run lint`：退出码 0（80 TS + 12 studio + 5 renderer，边界与 Anti-Slop 规则通过）
- `npm run typecheck`：退出码 0
- `npm run build`：`dist/desktop` 与 `dist/packages` 构建成功
- `./scripts/verify.sh`：ALL VERIFY CHECKS PASSED（含 secret scan）
- 视觉证据（macOS / Windows）：未采集（无 GUI 启动）；已在全新只读上下文完成独立复核，阻塞项 1–4 已修复并补充回归测试
- Gate 1.5 复核结论：通过（MCP 配置中心 + 公众号剪贴板 + 3:4 批量导出全链路已实现）
