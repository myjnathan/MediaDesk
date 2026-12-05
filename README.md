# CreatorHub Desktop

独立跨平台自媒体账号管理桌面客户端（参考 [xiaopu-ai/dsh-plugin-media](https://github.com/xiaopu-ai/dsh-plugin-media) 本地凭证与多平台聚合思路），面向**抖音、小红书、微信公众号、视频号、人人都是产品经理、少数派、优设、X** 等平台，内置商业化订阅额度校验与本地开放 API / MCP 接入能力。

## 架构目录

- `apps/desktop/`：Electron + TypeScript 独立客户端（平台适配器、本地加密凭证仓、额度账本、本地开放 API 网关）
- `apps/license-server/`：轻量云端 License 签发与订阅校验后端
- `.ai/specs/`：SDD 需求规范与任务清单（先审 Spec 再写代码）
- `scripts/verify.sh`：本地一键验证门禁

## 本地 AI 开发流程（Claude Code + SDD + Harness）

1. 开新隔离工作区：`pai-wt new <slug>`，进入输出的 worktree 目录。
2. 新需求建规范：`pai-dev-init --new-spec <slug>`，先在 `claude` 中澄清边界并确认 `spec.md`（Gate 1）。
3. 按 `tasks.md` 跑 Red → Green → `./scripts/verify.sh` 自愈循环。
4. 独立只读会话 Review 后人工终审（Gate 2），合并并执行 `pai-wt rm <slug> --delete-branch`。

## 快速验证

```bash
npm test
./scripts/verify.sh
```
