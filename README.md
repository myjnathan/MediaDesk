# MediaDesk

独立跨平台自媒体账号管理桌面客户端（参考 [xiaopu-ai/dsh-plugin-media](https://github.com/xiaopu-ai/dsh-plugin-media) 本地凭证与多平台聚合思路），面向**抖音、小红书、微信公众号、视频号、人人都是产品经理、少数派、优设、X** 等平台，具备商业化订阅额度校验与本地开放 API / MCP 接入能力。

- GitHub 仓库：`https://github.com/myjnathan/MediaDesk`
- 开发方法论：遵循 **5-Gate（Gate 0 产品与 UI 原型 → Gate 1 窄 Spec → Worktree TDD 循环 → Gate 1.5 独立 Anti-Slop Review → Gate 2 真实证据终审 + CI/CD 镜像）**

## 架构目录

- `apps/desktop/`：Electron + TypeScript 独立客户端（平台适配器、本地加密凭证仓、额度账本、本地开放 API/MCP 网关）
- `apps/license-server/`：轻量云端 License 签发与订阅校验后端
- `.ai/specs/`：Gate 0 产品大纲 (`00-prd-outline.md`) 与各窄切片 Spec/Tasks
- `.github/workflows/ci.yml`：GitHub Actions CI（1:1 镜像本地 `./scripts/verify.sh`）
- `scripts/ai-loop.py`：多角色 Claude Code 编排器

## 文档

- 用户指南：[`docs/user-guide.md`](docs/user-guide.md)（安装、BYOK、平台登录、MCP 只读拉稿、工坊 Diff、Draft-First、排期、伴侣 PWA、DSH、Phase-2 平台、故障排查）
- 发布与签名：[`docs/release.md`](docs/release.md)（品牌图标生成、Apple 公证、Windows 签名、发布门禁）

## 快速验证

```bash
npm ci
npm test
./scripts/verify.sh
```

