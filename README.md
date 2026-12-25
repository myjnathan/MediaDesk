# MediaDesk · 设计基线

本分支 `mediadesk/dsh-client` 是清理后的 MediaDesk 设计资料库，仅保留后续客户端实现所需的设计输入，不包含旧应用源码、构建产物、流程记录或运行依赖。

## 保留内容

- [`docs/assets`](docs/assets)：MediaDesk 主工作区、资料库、专注编辑、引导、作品、工具、后台、平台账号与侧栏引用等设计图稿。
- [`docs/prd`](docs/prd)：产品需求、信息架构、用户旅程、交互与视觉规格，以及 `studio` 可离线打开的交互原型。
- [`docs/product.md`](docs/product.md)：产品定位、核心任务、验收口径与边界。
- [`docs/plans/mediadesk-dsh-desktop-plan-20261225.md`](docs/plans/mediadesk-dsh-desktop-plan-20261225.md)：基于 DSH Desktop 开源代码二次开发的 P0–P4 规划和 M0–M5 路线。

## 开发基线

产品代码不在本分支：二次开发在官方 DeepSeek Harness（MIT）的独立 fork 中进行，固定上游基线 `e018ed8b99eca2bef24dcd5299146e4e9ab002c4`（`0.4.0-alpha.1`），开发目录为同级 `../mediadesk-dsh-desktop`。本分支保留设计证据和验收参照，旧实现及历史记录仍在 Git `main` 的历史中。
