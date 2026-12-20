# MediaDesk 并行开发

本轮由 Codex 分配范围、保留独立样本、集成和最终验收。工具分工只适用于这一轮。每个执行者先读[通用 Prompt](MediaDesk-Agent.md)，再按自己的任务卡开工。

| 执行者 | 范围 | 不变量 |
| --- | --- | --- |
| [Claude Code](claude-code.md) | [#4](https://github.com/myjnathan/MediaDesk/issues/4) 单页配文超长时局部修复 | 不改标题、图层、来源或其他页，不增加调用预算 |
| [Agy](agy.md) | [#7](https://github.com/myjnathan/MediaDesk/issues/7) 手机预览中的中文分行 | 不改文案、图元、画幅和素材定位 |
| Codex | [#5](https://github.com/myjnathan/MediaDesk/issues/5) 选段联调、回归与终验 | 单独评审每条分支，再验证组合结果 |

## 从最新主分支准备

在正确的 MediaDesk 仓库根目录执行一次。已有专属目录先运行 `git worktree list` 核对路径、分支和已有工作，匹配则复用，禁止强制覆盖。首次安装依赖用 Node 24，两个目录各自运行 `npm ci`，不要共享 node_modules。

```sh
git fetch origin main &&
git worktree add --no-track -b codex/claude-4-caption ../MediaDesk-Claude origin/main &&
git worktree add --no-track -b codex/agy-7-layout ../MediaDesk-Agy origin/main
```

## 两个终端分别启动

两条命令均从原仓库根目录执行。已经启动的任务不要重复启动。也可将对应任务卡直接粘贴到已打开专属工作树的 Agent 会话。

```sh
cd ../MediaDesk-Claude && test "$(git branch --show-current)" = codex/claude-4-caption && claude "$(cat docs/factory/agents/claude-code.md)"
```

```sh
cd ../MediaDesk-Agy && test "$(git branch --show-current)" = codex/agy-7-layout && agy -i "$(cat docs/factory/agents/agy.md)"
```

## 交付约定

- 通用 Prompt 适用于两人。任务卡限定写入范围，具体指令不扩大权限。每人只提交自己的分支，获授权时推送并建 Draft PR。没有远端写权限则保留本地提交，报告 SHA 和阻塞点，交给负责人。
- 开发和单元测试可并行。涉及窗口焦点的完整桌面测试在同一台电脑上串行运行。若对方正在执行，先完成自己的其他检查，等空闲再运行。每次使用独立临时用户目录。
- 不改另一人的文件、公共类型、依赖、版本号、CI、任务状态或 PAI。需要跨界时提交最小接口建议给 Codex。没有单独授权不得付费、上传、公开发布或替换安装版。
- 移交时报告分支、基线和提交 SHA、失败样本、前后证据、测试命令与结果、未验项及 PR。仅引用 Issue。不得自行关闭、批准、合并或接下一项。
- Codex 收到交接后核对每个 PR 的改动及最新 SHA 的 CI。在独立集成工作树合并候选，验证未参与开发的真实选段、四页图文和单页修改重开。比较同一构建内改稿前后的原图摘要，记录时间、模型费用和失败次数。按通用 Prompt 完成合并与主分支复验。仓库文档不会自动启动 Agent 或监听 PR。
