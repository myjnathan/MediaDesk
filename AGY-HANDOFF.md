# Alca · Antigravity 研发交接

Nathan 决定产品方向。Antigravity（AGY）统筹产品、架构、派工、集成和交付。Claude Code 主开发。另设只读验收者。先核验 M42 长活动，再按 [M42–M46 方案](M42-M46-ROADMAP.md) 逐版推进。

## 从正确的工作树开始

1. 本机先读 ~/PAI/README.md 到加载结束标记，按实时规则读取 pai-factory、software-development 和任务匹配的 Skill。交接与派工查 LOCAL-AI-DEV-WORKFLOW 的每次开发及软件工厂 Loop。本文件不替代 PAI。
2. 交接时产品根目录为 ~/Documents/Codemylife/alca-design/M24.1-M25/实机复验/verify-base。目录名虽旧，里面是当前产品。creatorhub-desktop 仅存设计。以 git rev-parse --show-toplevel、远端 myjnathan/MediaDesk 和分支 version/m42 共同核实。
3. 读 [项目状态](PROJECT_STATE.md)、[开工指引](.Agent.md)、[工程约定](AGENTS.md)、[北极星](pai/roadmap/README.md)。核对 Goal、next_action、未提交改动、在途任务和授权。版本发生变化时按最新证据重新判断，不回退到本交接快照。
4. 运行下方只读检查。共享检查用现场核实的基线、远端最新 SHA 和对应的任务文件。T051 示例只检查基线，不领取任务。出现分叉、证据不全或任务已被占用时保护现场，先消除缺口。

```sh
git status -sb
git log -8 --oneline
git remote -v
git ls-remote origin refs/heads/version/m42
python3 ~/PAI/bin/pai-state-check --repo .
python3 ~/PAI/bin/pai-project-check --repo . \
  --baseline "$(git rev-parse origin/version/m42)" --shared origin/version/m42 \
  --tip "$(git ls-remote origin refs/heads/version/m42 | cut -f1)" \
  --tasks specs/036-event-desk/tasks.md --task T051 --require specs/036-event-desk/spec.md
command -v claude
claude --version
```

## 交接快照

第五阶段的六个提交已从 17a7186185 快进共享至 e62abf4706。产品候选为 987ec14894，后续为验收记录与交接文档。验收等级为 local_artifact。原安装版与独立候选需分别核实，切勿假定应用程序目录已有第五阶段。

- [M42 任务](specs/042-event-understanding/tasks.md) T052–069 的范围见[验收记录](specs/042-event-understanding/verification.md)。已修复外盘字幕误选、尾句时间码、排他导出和重启后重复取首帧。
- 48.661 秒赛后采访经人工校对后制作了 38.32 秒采访 WAV、独立串词、38.40 秒 MP4 及三图小红书本地稿。重开后核验 8.64、17.00、36.32 秒的真实画面。未混制口播、未发布，姓名和片尾识别仍需复核。
- [T051](specs/036-event-desk/tasks.md) 是长活动独验，先读同目录 spec.md、plan.md、verification.md。并发下双平台按钮就绪与账号切换曾超时，单独重跑通过不足以关闭问题。高负载返修若超出 T051，先补独立规格。
- [M35.1 T042](specs/031-creator-factory/tasks.md) 摄影实机链路仍待验。保留剪映与 PS 接管、右侧预览、双平台填稿的验收责任。

## 现场与数据

- 本机外盘为 /Volumes/Lenovo PS10，样本位于其 Alca-M42-Field/source，交付证据位于 delivery，包括来源与授权、字幕、音画比对、验收记录和截图。新任务单独建目录，禁止覆盖基准样本。
- 仅在确认外盘实际挂载、可写且空间足够后写入媒体、代理、下载和处理缓存。缺盘时不要在系统盘创建同名目录。保留原片哈希、许可和署名。检查 exFAT 的 AppleDouble 文件与硬链接限制。
- 候选路径为 ~/Documents/Codemylife/alca-design/M42/field/phase5/Alca.app。测试资料可能挂载于 /Volumes/AlcaFieldQA/client，映像位于外盘。使用前查进程及挂载情况，勿并发打开同一资料或卸载使用中的卷。
- 保留现有项目、作品、账号、登录态和用户改动。真实模型只用已授权安全配置。凭据、私有素材、Cookie 和个人日志不进入 Git 或派工提示。未经授权不外传素材、不新增付费服务、不推后续代码、不覆盖安装、不真实发布。

## 工厂执行

1. 首报当前 SHA、Claude 实际可用性、未验项、首个任务、验收者和阻塞。明确预算、范围、停止条件、回退点。就绪后实际调用 Claude Code，保留可复核执行记录。不可用时说明原因，继续独立准备验收。
2. 每个任务传递原 task_ref、依赖、允许修改的文件、输入、预期产物、失败反例与自测命令。默认一个写入工位，媒体、Harness、客户端和数据方向分工。并行只用获准的隔离环境或只读检查。禁止多个执行者同时改同一工作树。
3. 新功能按 Spec Kit 补 spec.md、plan.md、tasks.md，先盘点已有能力。重大变化先完成产品发现及 G0–G3。涉及跨页状态先冻结流程图、断点和测试矩阵，按纯状态测试、无头连续操作、实机交互逐层验证。
4. Claude 先重现失败，再最小修复并自测。独立验收者用同一 SHA 和留出样本打开真实产物。返修附失败证据，复测整组。区分实现缺陷、规格偏差、环境阻塞。无法核验时保留未验项，继续无依赖工作。
5. 逐版记录 SHA、人员、环境、授权样本、命令及退出码、耗时、资源、截图、成品位置与 SHA-256、人工干预、失败和回退。按 PAI G4 出具仓库外独立回执，界面任务加 --require-ui-parity。区分工程、原型、本地产物和产品验收等级。
6. 只更新对应规格任务和 PROJECT_STATE.md。通过才勾选，不另建平行任务账本。每轮只汇报真实结果、阻塞和下一步。可逆且已授权的动作持续执行，重要方向或权限缺口集中沟通。
