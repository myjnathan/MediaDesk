# M2 · 桌面工作空间与 H2 验证

[English](m2-workspace.md) | 中文

2026-12-26，Nathan 批准 M2 和 M3 规格。执行者 Codex，本地独立 fork，未委派并行开发。目标为可撤销的 macOS arm64 候选。依据 W2–W4 (`mediadesk-dsh-desktop-plan-20261225.md`)、M1 (`m1-baseline-validation-20261225.md`) 和设计库 creatorhub-desktop@c6f69c0 的 docs/prd/workspace-states.md、docs/prd/journeys.md、docs/assets/readme-main-workspace.png。

## 改码前对账

- G0 个人创作者在同一会话内切换创作上下文，验证切换后能否接着输入。现有离线原型不证明真实 DSH 可以承载该布局，成品采用及再次委托留待 M3 及以后。
- G1 Nathan 本轮已批准 M1 验证后待确认的 M2 范围。W2 独立名称、图标、菜单、欢迎及数据隔离 → W3 导航与主题 → W4 单一会话、布局与页面状态。暂不生成、入库、发布、调用真实模型或操作账号。资料、作品、任务尚未接入的能力显示边界，禁止假计数或假回执。
- G2 ui-layout 独占 root，sidebar、rightbar 已被占用。H2 在该插件内选择专属外层布局，保持同一 AppFrame 子树与原始主面板、设置、工具和 Host。若需改会话内核、复制输入框或旁路授权即停。仅显式 MEDIADESK_LOCAL=1 的本地 unsigned mac-arm64 包启用，独立输出、userData 下 Host 目录、无 dsh 协议注册或官方更新。回退用原命令不设开关，恢复 M1 验证提交的代码即可，不删用户数据。
- G3 开工时 pai-state-check 为 STATE_OK，唯一工作树 mediadesk/desktop-client 位于 M1 验证提交，无未提交改动。共享检查无 --shared/--tip 返回 BLOCKED，实查 origin 仅为官方，上游 master 已前移，本地分支不在远端。此项为单人本机 fork 的隔离验证，无共享交接或合并。git ls-remote 官方 dsh-v0.4.0-alpha.1 与批准基线（见项目状态）一致。设计库干净。已核验锁定的 Node 24.22.3 缓存和开发头、pnpm 11.28.5、M1 应用与可用磁盘。只开展本机 M2，独立验收另计。

## 流程和断点

```mermaid
flowchart LR
  A[独立启动] --> B[欢迎]
  B -->|稍后配置| C[Muse 与空白创作区]
  B -->|缺少密钥| B
  C --> D[输入但不发送]
  D --> E[资料] --> F[作品] --> G[任务] --> C
  C --> H[设置或会话侧栏] --> C
  C --> I[完全退出] --> A
```

|用例|层次与输入|预期、失败线与恢复|
|---|---|---|
|M2-01|L1 Node 构建配置，继承官方标识或更新变量|预览包独立、无官网更新或协议，普通构建保持原样，越界目标拒绝|
|M2-02|L2 无头组件，输入后连切四页、返回|同一编辑器节点和内容，单一选中状态，可切换布局，不伪造成品|
|M2-03|L3 真实 .app，空凭据、稍后配置、切页、设置、重开|显示 MediaDesk，配置可返回，真实会话可见，缺模型不假成功，隔离目录可复用，不承诺跨重启保存未发送文本|
|M2-04|1440×900、1280×800、1024、窄窗口、浅深色|桌面常驻 Muse，舞台和配文区，窄屏重排，长输入不遮挡操作。设计稿非空内容留 M3|
|M2-05|回归|原 DSH 布局、构建检查、GUI 与 Web 回放，记录未测或环境失败。只读独立复核前保持待验|
