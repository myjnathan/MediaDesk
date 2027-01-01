# M45 · 一份事实，多平台独立交付

基于 M42–M44 已核验的活动原片、字幕、时间码、来源许可与工程产物，M45 在活动制作台新增「多端交付」模式：以唯一的**事实母版**为源头，为小红书、抖音、公众号、视频号、哔哩哔哩、X 英文与广播生成原生独立表达；支持**参数化批量变体模板**（`rows.json` + `data-composition-variables`）渲染 `16:9` / `9:16` 成片；严格隔离不同平台与账号，如实披露七端支持层级，默认**止于本地准备与发布前**，不执行真实登录、上传或发布。

## 用户旅程

```mermaid
flowchart LR
  A[从活动选段冻结事实母版 masterVersion/Hash] --> B[核对七端支持层级与隔离账号]
  B --> C[按平台+账号派生独立稿件]
  C --> D[单独改稿/调序/核对实际账号后本地准备]
  D --> E{母版更新或某端改稿/账号过期?}
  E -->|账号过期| F[仅暂停对应账号任务，其余照常]
  E -->|改稿/母版更新| G[仅受影响准备版本变 stale，支持仅重试受影响项]
  C --> H[编辑或导入 rows.json 批量变体模板]
  H --> I[真实渲染 16:9/9:16 变体 MP4 并校验互不污染]
```

## 行为规格与硬性不变量

1. **不可变事实母版**：保留 `version`、确定性 `hash`、逐句原话引用（`cueId`、`source`、`start`、`end`、`speaker`、`text`、`license`）、作者观点与媒体清单。修改母版时提升版本与哈希，不覆盖已手改派生稿正文，仅把绑定旧哈希的既有准备标记为 `stale`（`staleReason: 'master_updated'`）。
2. **七端原生表达与诚实支持层级矩阵**：覆盖 `小红书`、`抖音`、`公众号`、`视频号`、`哔哩哔哩`、`X 英文`、`广播` 七端，明确展示四列状态：`本地生成`、`可填稿`、`平台已接收`（默认 `false`）、`未验证缺口`；绝不宣称平台已接收或已发布。
3. **跨账号与跨平台严格隔离**：
   - 每份派生稿深拷贝并绑定 `{ masterVersion, masterHash, accountId, accountName, editionVersion, mediaOrder, status }`。
   - 改一端稿件或媒体顺序，**仅**修改目标派生稿并使其旧准备变为 `stale`（`staleReason: 'edition_modified'`），母版与其余平台/账号稿件内容、顺序与准备状态零变化。
   - 暂停或将 `(platform, accountId)` 设为 `expired` 时，**仅**暂停该平台该账号下任务（`paused_expired`），同平台其他账号与其他平台不受影响。
   - 本地准备前强制重新核对 `verifiedAccountId === edition.accountId`；不匹配时明确拒绝（`account_mismatch`）。
   - 执行 `X 英文` 正文与话题合计 `<= 280` Unicode 码点硬校验及与 `PublishRules.ts` 一致的格式限制；所有准备均止于 `prepared_local`（`platformReceived: false`）。
   - 「仅重试受影响项」只重算 `stale` / `failed` 且账号有效已核验的派生稿，不触碰无关 `prepared_local` 或 `paused_expired` 任务。
4. **参数化批量变体模板（`rows.json` + `data-composition-variables`）**：
   - 支持编辑或导入 `rows.json`（1–8 行，唯一 `rowId`、唯一 `(platform, accountId, rowId)`、`aspect: '16:9' | '9:16'`、`variables: { title, badge, hook, cta }`）；拒绝重复键、空标题、非法画幅或 X 超 280 码点。
   - 导出脱敏 `data-composition-variables` HTML/JSON 片段（不含本机绝对路径）。
   - 通过 FFmpeg 真实渲染各变体独立 MP4（沿用 M42 `-ss <start> -i` + `atrim=duration=<len>,asetpts=PTS-STARTPTS` 音频完整性约束 + `textfile=` 安全 CJK 字体 + 更清爽的 `borderw=2` 描边），返回逐行 `sha256` 与 `ffprobe` 指标；支持 `requestId` + `active()` 取消并清理临时目录。
5. **与既有 Studio 兼容且不增加右侧主卡入口密度**：
   - 「多端交付」作为 `EventDesk` 顶栏第四模式标签挂载；`MultiPlatformDesk` 内部不再叠加第二层 sticky 顶栏，表格采用自然换行（`overflow-wrap: break-word`）。
   - 最小放宽 `Studio.tsx` `eventDraft` 的通道类型至 `Channel`，保留 `EditionDesk`、`CreatorAccounts` 既有行为零回归。
