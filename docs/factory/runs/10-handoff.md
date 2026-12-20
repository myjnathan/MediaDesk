# #10 (A07) 交接记录

- 分支／位置：`codex/l0-10-accounts`（worktree `../wt-10`），起点 `origin/main` `0db0685`
- 实现检查点：`dd6d0d8`（本交接文件随后的本地提交仅包含本文件；未 push、未合并、未发布）
- 依据：`docs/prd/A07.md`、`docs/prd/rules.md`、Issue #10、任务卡 `../card-10.md`
- 结论：本地自测通过；**未做独立验收，不宣称独立验收通过**，等待调度方外部验收。

## 差异摘要（实现提交 `dd6d0d8`，26 文件 +2273/-10）

- **账号注册与持久化**：`apps/desktop/src/main/creator-account.ts`、`shared/creator-account.ts`
  - 默认账号（`id: null`）沿用升级前的 `creator/memory.json`；命名账号对应既有 `creator/accounts/<id>/memory.json`。
  - 注册表 `<dataDir>/creator/accounts.json` 原子写入（0600）、串行锁、严格校验；损坏/未知当前账号/软链接路径 fail-closed；名称 1..24 字符，去重不区分大小写，最多 20 个命名账号。
  - 新建账号自动切换（「新建并切换」）。
- **IPC**：`shared/ipc-channels.ts` 新增 `creator:accounts`、`library:migrate`；`handlers-accounts.ts` / `handlers-migration.ts` 校验 payload 并接入 `electron-shell.ts`。
- **记忆按账号隔离**：`creator-tools.ts`
  - `creator:tools` 的 `read/remember/forget` 与 `creatorTurn` 读取均由主进程按当前账号决定命名空间；渲染进程传入的 `accountId` 被丢弃，避免跨账号读写。
  - `creatorTurn` 只召回当前账号条目。
- **UI**：
  - 设置（`AccountsPane`）固定显示「当前创作账号」；新增「创作账号」页（`CreatorAccountPanel`：账号列表、切换、新建并切换）与「旧库迁移」页（`LibraryMigrationPanel`）。
  - 创作页（`StoryDesk`）常驻 `CurrentAccountBadge`，显示当前账号并可点击进入设置的「创作账号」页。
  - 扩展中心「记忆」页显示当前账号，账号切换后重新加载该账号记忆；保留查看、编辑更正（旧版置过期并保留历史）、遗忘（删除全部版本）。
  - 所有新增样式仅使用 `design-tokens.css` 变量，无原始颜色、无内联样式、无嵌套卡片。
- **旧库副本迁移**：`library-migration.ts`（编排/报告/失败清理）+ `library-migration-source.ts`（只读源检查）
  - 只读源目录（拒绝源/目标重叠、`作品`/子目录/文件软链接与特殊文件、超限文件）；仅接受 `作品` 目录本身或含 `作品` 的旧数据目录。
  - 复制到隔离副本 `<dataDir>/迁移副本/<batchId>/作品/<id>/...`，不写入正式 `<dataDir>/作品/`，不上传/发布。
  - 报告 `迁移报告.json`：`summary{works,versions,attachments,failures}`、每个版本 `id/title/version(edition 或目录 id)/files[{path,bytes,sha256}]`、失败项。
  - 复制前后逐文件摘要校验；复制后重扫源清单，发现源文件变化即停止并清理半成品；硬失败（ENOSPC/权限/只读等）清理 `.staging`，写失败记录 `<dataDir>/迁移副本/失败记录/<batchId>.json`，返回 `status:"failed", destination:null, recoverable:true, sourceUntouched`。
  - 模拟磁盘不足接缝：单元测试 `{failAfterFiles}`；E2E 仅当 `MEDIADESK_E2E=1` 且 `MEDIADESK_E2E_MIGRATION_ENOSPC=1` 时在首个文件写入后模拟 ENOSPC。
- **测试与冒烟**：`tests/creator-accounts.test.ts`（6）、`tests/library-migration.test.ts`（6）、`tests/accounts-ui.test.ts`（4）、`scripts/smoke-accounts.mjs`（真实 Electron UI）。

## 实际命令与退出码

| 命令 | 退出码 | 结果摘要 |
| --- | --- | --- |
| 基线 `./scripts/verify.sh`（首次） | 127 | `oxlint: command not found`：预置 `node_modules` 软链接目标 `MediaDesk-build-0db0685/node_modules` 不存在；已将未跟踪的 `node_modules` 软链接改指同版本本地构建目录 `MediaDesk-wt-12-jianying/node_modules`（lockfile 一致），未安装依赖 |
| 基线 `./scripts/verify.sh`（修软链接后） | 0 | 基线健康 |
| 新用例实现前 `node --test tests/creator-accounts.test.ts tests/library-migration.test.ts tests/accounts-ui.test.ts` | 1 | 3 个测试文件因新模块缺失失败（先失败后实现） |
| 实现后同 3 个测试文件 | 0 | 16/16 通过 |
| `npm run lint` | 0 | 边界 + Anti-Slop + oxlint 全绿 |
| `npm run typecheck` | 0 | `tsc --noEmit` 通过 |
| `npm test` | 0 | 289/289 通过（新增 16） |
| `npm run lint && npm run typecheck && npm test` | 0 | 组合链通过 |
| `npm run build` | 0 | electron-vite main/preload/renderer 构建成功 |
| `node scripts/smoke-accounts.mjs`（最终） | 0 | 真实 UI：创建摄影号/知识号、相反偏好、更正摄影号、遗忘知识号、重启、切换核对、迁移成功（2 作品/2 版本/12 附件摘要/1 失败项）、ENOSPC 模拟迁移失败保留旧库 |
| `./scripts/verify.sh`（最终，已 `git add` 新文件后） | 0 | `ALL VERIFY CHECKS PASSED.`（8 项门禁；289 tests） |

备注：`smoke-accounts.mjs` 首次执行退出 1，原因是脚本在账号尚无记忆时等待不存在的 `#ext-memory-list`（脚本自身断言问题，已改为读取面板文本），随后通过。完整 `verify.sh` 有一次在既有 `scripts/smoke-side.mjs:122` 出现「窗口失焦，已停止检查。」；单独重跑 `node scripts/smoke-side.mjs` 退出 0，随后完整 `verify.sh` 两次退出 0（含最终 staging 后一次）。未修改既有 smoke/verify 脚本。

## 产物位置

- 账号注册表：`<dataDir>/creator/accounts.json`；默认账号记忆：`<dataDir>/creator/memory.json`；命名账号记忆：`<dataDir>/creator/accounts/<accountId>/memory.json`。
- 迁移隔离副本：`<dataDir>/迁移副本/<batchId>/`，内含 `作品/<workId>/...` 与 `迁移报告.json`；硬失败记录：`<dataDir>/迁移副本/失败记录/<batchId>.json`；正式作品目录 `<dataDir>/作品/` 不被迁移写入。
- 最终冒烟隔离目录：`/private/var/folders/5w/s8rx6tjx6q7c5tlpsrrc54jm0000gn/T/md-accounts-U8xjCX`（`data/` 内含账号与迁移产物，`legacy/` 为合成旧库源）；成功批次 `mig-mxvwa8aj-1be676`，失败记录 `mig-mxvwa948-c0f586.json`。
- 报告字段：`summary.works`（不同作品标题数）、`summary.versions`（作品版本目录数）、`summary.attachments`（文件摘要数，含 `作品.json`/`正文.md`/媒体/嵌套交付文件）、`summary.failures`；每个版本列出全部文件相对路径、字节数与 SHA-256。

## 未测项与边界

- 未做独立验收/外部走查；本文只记录实现方自测。
- 未连接真实平台账号，未登录、未上传、未发布（#10 范围外）；默认本地。
- 未耗尽真实磁盘：ENOSPC 由单测 `failAfterFiles` 与 E2E 环境变量模拟。
- 旧库迁移使用临时目录合成兼容作品目录（含嵌套附件与损坏项），未触碰真实 `~/Library` 数据或真实旧版安装库。
- 仅在 macOS 本机运行；Windows/Linux 未实机运行。
- 未验证内容准确性、审美、真实模型对偏好的采用效果。
- 修改边界：未改 `.ai/PROJECT.md`、`docs/prd/*`、`scripts/verify.sh`、任何 acceptance/L0 判据或真实作品/账号数据；新增 `scripts/smoke-accounts.mjs` 为任务卡明确要求的自测脚本。
