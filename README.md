# MediaDesk

**首版开发入口**　[交付地图与依赖](docs/factory/wbs.md) → [工作包与验收](docs/factory/tasks.md) → [GitHub #50 与当前状态](https://github.com/myjnathan/MediaDesk/issues/50)。[需求地图](docs/prd/README.md)说明用户行为，[技术设计](docs/architecture/README.md)说明实现边界。先核对基线再认领。

MediaDesk 是面向独立创作者的本地优先自媒体生产系统。目标是从一句需求出发，按需研究、制作图文与视频、检查成品，并按账号核实多平台交付结果。

**开发前必读 [产品定义与验收标准](docs/product.md) 和 [工程宪章](.ai/PROJECT.md)。** 产品目标与当前支持范围分开记录。0.1.107 的本地保存或推入草稿箱不代表已公开发布。

- GitHub 仓库：`https://github.com/myjnathan/MediaDesk`
- 开发方法论：遵循 **5-Gate（Gate 0 产品与 UI 原型 → Gate 1 窄 Spec → Worktree TDD 循环 → Gate 1.5 独立 Anti-Slop Review → Gate 2 真实证据终审 + CI/CD 镜像）**

- [分工、任务卡与持续研发](docs/factory/agents/README.md)

## 当前范围

- [05.1 架构与流程图](docs/architecture-review/proposal-05.html) 和 [A 阶段决策与证据](docs/factory/phase-a.md)
- `apps/desktop` 提供 Electron 桌面应用、创作界面、网页侧栏与平台适配。
- `packages/core` 提供本地存储、凭据、模型、MCP 和排期提醒。
- 0.1.118 为开发构建。旧版本用户指南与历史测试不能作为当前能力声明。

## 快速验证

```bash
npm ci
npm test
./scripts/verify.sh
```

