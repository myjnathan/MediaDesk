# Design: Works format semantics

## 领域模型

- `WorkFormatKind = "mixed" | "gallery" | "thread" | "single"`。
- `WorkFormat = { kind, short, label }`，由纯函数 `describeWorkFormat(item)` 计算；`describeBilingual` 在返回既有 `WorkRowModel` 时附带 `format`。
- 当前正式保存契约要求小红书恰好四张图卡、X 为 1–8 段；因此 L2 只经真实 `bilingual-save` 验证可达的 `gallery`/`mixed`，`thread`/`single` 由 L1 防御性矩阵覆盖，不写损坏作品伪装入口可达。

## 视图与样式

- `WorksWorkspace` 用 `FORMAT_ICONS: Record<WorkFormatKind, typeof Image>` 直接映射 lucide 图标；`BookOpen` 从作品页移除。
- `.work-thumb` 由居中网格改为垂直 flex（图标 + 短标签），继续使用 `--proto-search-bg` / `--proto-list-icon-ink` 令牌；无嵌套卡片、无 emoji。
- 无障碍语义放在 `role="img"` 容器：`aria-label` 与 `title` 均为 `作品形态：<精确数量文案>`，内部短标签 `aria-hidden="true"` 避免重复朗读。

## 验证

- L1：[work-format.test.ts] 3 项纯 Node；先确认缺失导出红灯，再实现转绿。
- L2：[smoke-works-formats.mjs] 隔离 Electron，通过真实 `studio:works bilingual-save` 保存两份合法夹具，核对图标类名/标签/无障碍名/详情，并检查 960×640 标签边界。
- L3：人工打开 1280×840 与 960×640 截图，检查图标与短标签居中、窄窗副信息折行不重叠。
