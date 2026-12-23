# MediaDesk

> 面向独立创作者的**本地优先**内容生产桌面应用。从一份大纲和按需授权的本地资料出发，在同一工作台生成、预览、修改并进行推送，无需开发环境或外部 Agent。

---

## 核心界面与原型预览

### 首次启动 · 创作伙伴 Muse

![MediaDesk 首次启动与创作伙伴引导](docs/assets/readme-workspace.png)

### 默认创作工作台（左侧常驻对话 · 右侧多端成品）

![MediaDesk 默认创作工作台](docs/assets/readme-main-workspace.png)

### 三种看稿模式（并排审阅 / 沉浸看稿 / 读者视角）

![MediaDesk 三种看稿方式对比](docs/assets/readme-visual-compare.png)

### 资料库与出处检索

![MediaDesk 资料库与带出处检索](docs/assets/readme-sources.png)

### 专注编辑与锁定保护

![MediaDesk 专注编辑与第三页标题锁定](docs/assets/readme-editing.png)

### 多平台文本校样

| X 英文（纯文字单帖） | 公众号长文（二期规划预览） |
|---|---|
| ![X 英文单帖预览](docs/assets/readme-x.png) | ![公众号长文预览](docs/assets/readme-wechat.png) |

### 双语图文成品样张

| 中文小红书图文样张 | 英文 X 图文样张 |
|---|---|
| ![中文小红书图文样张](docs/discovery/sample/zh.png) | ![英文 X 图文样张](docs/discovery/sample/en.png) |

---

## 系统架构

MediaDesk 采用**模块化单体 + 隔离执行进程**的本地优先架构。核心规则不依赖 Electron、具体模型或特定平台；宿主持有凭证与最终权限边界，后台执行进程负责委托与恢复，媒体与不可信内容分别运行在隔离环境。

```mermaid
flowchart TD
  UI[桌面工作区 · 会话与成品预览] -->|意图与选区| Host[主进程 · 生命周期、凭证、权限]
  Host -->|受限请求| Run[后台执行进程 · 委托与恢复]
  Run --> Core[作品、身份、版本与交付规则]
  Run --> K[授权资料与记忆检索]
  Run -->|候选动作| Gate{权限与当前版本允许吗}
  Gate -->|允许| Tool[模型、原生工具、MCP 与连接器]
  Gate -->|媒体制作| Media[媒体工作进程]
  Gate -->|不可信内容| Box[隔离网页或系统沙箱]
  Gate -->|缺条件| Wait[只挂起相关步骤]
  Wait -->|授权或替代方案| Gate
  Tool --> Check[核验真实结果]
  Media --> Check
  Box --> Check
  Check -->|合格| Core
  Check -->|可修复| Run
  Core --> Store[(本地 SQLite 与作品文件)]
  Core -->|进度、版本与回执| UI
```

### 核心设计取舍

- **独立桌面客户端**：Electron + TypeScript + React 19 + Zustand，普通用户只需配置模型 API，无需本地开发环境或外部 Agent。
- **自有轻量 Harness**：自控目标、权限、修订版本、中断恢复与交付核验，底层模型与 SDK 可替换。
- **一个伙伴，按需分工**：简单任务直接完成，复杂任务拆分独立步骤，所有修改均保留可追溯版本与作者锁定。
- **本地优先，预留同步**：作品、身份、引用和回执默认保存在本地；关窗后可按授权继续准备候选，完全退出即停止。
- **严格交付分级**：本地保存、填入平台、可重开的平台草稿、公开发布分别取证，未知外部状态只查询、不盲目重投。

---

## 项目现状

- **当前阶段**：`Build`（按 #50 已确认范围继续首版开发与验收；验收等级保持 `local_artifact`，真实模型、平台账号与真人采用仍待外部证据）
- **首版范围**：中文小红书图文卡片 + 英文 X 文本（纯文字 / 图文）、授权文件夹与渐进 Wiki、代码视频独立播放、关窗后台候选、受控工具中心。
- **二期规划**：公众号、抖音、配音字幕、剪映工程、生成镜头与多端排期。

---

## 延伸阅读

- [产品定位与文档地图](docs/README.md) · [P6 架构分册](docs/architecture/README.md) · [P5 交互原型说明](docs/prd/studio/README.md)
- [GitHub 研发总入口 #50](https://github.com/myjnathan/MediaDesk/issues/50)
