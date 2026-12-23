# works-library-formats Specification

## Purpose

Define truthful, distinguishable visual semantics for each local work row so readers can scan composition at a glance without mistaking a generic icon for real cover art.

## ADDED Requirements

### Requirement: 作品行形态由真实摘要计数决定

系统 SHALL 依据本地作品摘要的 `xhs.cards` 与 `x.posts` 归一化计数（非有限值按 0，负数按 0，小数向下取整）判定形态：图卡多于 1 且串帖多于 1 为 `mixed`，图卡多于 1 且串帖不多于 1 为 `gallery`，图卡不多于 1 且串帖多于 1 为 `thread`，其余为 `single`。判定 SHALL NOT 改变原有行标题、副信息、排序、搜索、审核/交接状态或详情键。

#### Scenario: 四张图卡配多段 X 串帖

- **WHEN** 摘要为 4 张图卡与 3 条 X 串帖
- **THEN** 形态为 `mixed`，短标签“图卡+串帖”，精确文案“小红书 4 张图卡 · X 3 条串帖”

#### Scenario: 四张图卡配 X 单帖

- **WHEN** 摘要为 4 张图卡与 1 条 X 串帖
- **THEN** 形态为 `gallery`，短标签“多图卡”，精确文案“小红书 4 张图卡 · X 单帖”

#### Scenario: 单张图卡配串帖或单帖

- **WHEN** 摘要为 1 张图卡与 3 条串帖，或 1 张图卡与 1 条帖
- **THEN** 分别得到 `thread`（“串帖”）与 `single`（“单帖”），精确文案分别说明“小红书单张图卡 · X 3 条串帖”与“小红书单张图卡 · X 单帖”

#### Scenario: 损坏或边界计数

- **WHEN** 摘要计数为 `NaN`、负数或小数
- **THEN** 不抛出异常：非有限/负数归零，小数向下取整后按同一矩阵分类

### Requirement: 作品行以不同矢量图标、短标签和无障碍文案呈现形态

作品页 SHALL 在缩略图区域内按形态渲染不同 lucide 图标（`mixed` → `Layers`、`gallery` → `Images`、`thread` → `MessagesSquare`、`single` → `Image`）及可见短标签；缩略图 SHALL 提供 `role="img"`、以“作品形态：”开头的精确 `aria-label`、同文 `title` 与 `data-work-format`。图标区域 SHALL NOT 继续统一使用 `BookOpen`，SHALL NOT 冒充真实封面；原有收藏、审核/分发按钮与点开详情 SHALL 保持可用。

#### Scenario: 正式入口保存两类当前可创建作品

- **WHEN** 隔离应用经 `studio:works` 的 `bilingual-save` 保存“多图卡 + X 单帖”和“四图卡 + X 三条串帖”两份作品并进入作品页
- **THEN** 两行分别渲染 `Images` 与 `Layers`，可见短标签分别为“多图卡”“图卡+串帖”，无障碍名称为各自精确数量文案，且不再出现统一 `BookOpen` 图标

#### Scenario: 宽窄窗口读取与详情导航

- **WHEN** 在 1280×840 与 960×640 窗口查看作品列表，并点开混合形态作品
- **THEN** 短标签完整位于缩略图边界内；窄窗下副信息可换行但不与徽标/操作按钮重叠；详情抽屉仍展示被点开的同一作品
