# Change: 作品列表按图卡与串帖形态显示可区分语义图标

## Why

作品页每一行原本固定使用同一个 `BookOpen` 图标，无法从缩略图区域区分只有多张图卡配 X 单帖的作品，与同时含多段 X 串帖的作品；图标还容易被误解为真实封面。形态应由现有本地摘要中的图卡数与串帖段数决定，并同时提供可见短标签与精确无障碍说明。

## What Changes

- `WorkRowModel` 增加 `format`，由纯函数 `describeWorkFormat` 依据 `xhs.cards` 与 `x.posts` 归一化计数后分类为 `mixed`、`gallery`、`thread`、`single`。
- 作品行缩略图按分类渲染 `Layers`、`Images`、`MessagesSquare`、`Image` 四种 lucide 矢量图标与可见短标签，并以 `role=img`、精确 `aria-label`、`title` 和 `data-work-format` 暴露语义。
- 保留现有标题、副信息、审核/回读徽标、排序、搜索、收藏、详情导航及后台逻辑；不改作品保存契约与 IPC。
- 增补 L1 领域反例、L2 隔离 Electron 真实保存入口与宽窄窗口截图检查。

## Capabilities

### New Capabilities
- `works-library-formats`: 作品列表按真实图卡/串帖数量提供可区分、可访问且不自称真实封面的形态图标与标签。

### Modified Capabilities

## Impact

影响 `apps/desktop/src/renderer-react/domain/works.ts`、`ui/WorksWorkspace.tsx`、`ui/pages.css`；新增 `tests/work-format.test.ts`、`scripts/smoke-works-formats.mjs` 并接入 `scripts/smoke-e2e.sh`。不涉及账号、模型调用、发布、存储格式或原生依赖。
