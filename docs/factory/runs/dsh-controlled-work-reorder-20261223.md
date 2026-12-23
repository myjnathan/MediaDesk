# 受控显式卡片重排与迟到的后台状态写入修复

## 新增重排边界

- 只读 `work_cards_list(workId)` 经宿主桥 `/v1/works/cards` 调用真实 `loadBilingualDocument(currentAccount)`，只投影两个版本修订、批准状态、是否附加图卡，以及有序卡片 id/position/title/locked。模型先经 `works_list_recent` 发现本账号真实 workId，再读取具体卡片。
- 写申请 `work_reorder_request(workId, edition, cardId, delta)` 只接受当前账号文档、合法 edition、卡片及非零整数 delta（绝对值≤10）。协调器 `work.reorder` 策略将 version、cardId、delta、expectedRevision 纳入 canonical digest；HostGrantLedger 增加同名的受控动作类别，账本仍精确绑定账号、目标及摘要。
- 左栏显示“确认重排作品卡片”，摘要含真实版本、原目标位置/交换对象与“只改页序，不改文案/批准状态，不发布”。确认前不写。确认签发并立即消费一次性授权后，在现有 `withBilingualDocLock` 内重新读取文档、核对 expectedRevision 和图卡前提，只调用既有 `reorderEditionCard` 并使用现有 `saveBilingualDocument`。版本已变化、不可交换或保存异常时返回“未确认生效”，不自动重试。
- 插件现在注册 9 项自有工具：4 个读工具（作品/委托/排期/作品卡片等）和 pause/resume/revoke/task.cancel/work.reorder 五种写申请；官方原生工具仍全禁用。

## 修复真实后台竞态与严格回执

本轮复跑发现旧后台 runner 的迟到 `#stop` 可能与 `pause()` 抢同一状态锁，先写 `stopped` 后，协调器仍因返回对象非空而报成功；这是真实缺陷。修复：

1. `BackgroundDelegateService.pause(id)` 在进入异步锁前登记 `#pausing` 意图；`#stop` 不得覆盖带暂停意图的 active 记录，最后在 finally 清除意图。
2. `DshActionCoordinator` 每类动作明确规定生效结果状态（paused/active/revoked/cancelled 等）。回调返回非预期状态不返回成功回执，授权已消费也不自动重试；UI 显示冲突错误，提示读真实状态。
3. 新增第 6 项协调器红绿：mock pause 写回 stopped 时确认结果 `ACTION_NOT_APPLIED`、授权无残留、重试无效。

## 真实 Electron 实测

`scripts/smoke-dsh-chat.mjs` 仍使用固定随包官方 DSH/Node 与隔离非空甲乙账号。为隔离证据，回环模型桩只对带自有工具声明的官方 DSH 请求返回确定性模型回合；旧后台 runner 请求单独计数并保持等待，不授予旧模型完成结果（本轮计数 0 次）。完整链先在开发构建、再在重建未签名 `release-dsh-bundle-smoke/mac-arm64/MediaDesk.app`（无 `/tmp` 运行时env）通过，开发连续两次通过：

1. 委托 pause/revoke、排期 task.cancel 与作品/委托读取隔离回归继续通过；暂停之后真实状态稳定为 paused，不再被迟到 runner 写回 stopped。
2. 当前甲作品前两张为“留白构图入门”“压低地平线”。用户请求将《压低地平线》上移一位；模型先调用 `works_list_recent` 得到真实 workId，再调 `work_cards_list` 得到有序真实卡片。
3. 模型自主调用 `work_reorder_request(edition=xhs, delta=-1)`；UI 确认卡摘要明确“将第2页「压低地平线」向上移动1位至第1页”“只改页序，不改文案/批准状态，不发布”。
4. 点击前真实文档标题序列、revision 均不变；请求数 25。点击“确认重排作品卡片”后回执显示已重排，不新增模型调用（仍 25）。
5. 真实保存后的前两张交换为“压低地平线”“留白构图入门”，其余卡序不变，xhs revision 从 1 到 2；按卡片 ID 核对各自 caption 未变、approval 未变。同 actionId 重放返回 `REQUEST_CONFLICT`。
6. 模型再读 `work_cards_list` 看到新顺序和 `"revision":2`，生成最终回复。共 27 次官方回环模型请求、每次九项自有工具；无 renderer错误/进程残留。
7. 完整走查脚本增至 LOC 门禁后，将确定性模型桩拆至 `scripts/smoke-dsh-model.mjs`（走查321行、桩130行），开发与打包应用再次通过同一九工具链；最终完整验证8/8、260项（257 pass、3显式skip）。

## 未验与边界

只验证本地未批准作品的页序交换。未验证改期重排故事任务、锁页冲突 UI、X 版本图卡、真实模型确认质量、恢复启动旧 runner、远端平台/发布、Computer Use 人工终验或签名分发。旧后台 runner 仍存在且未迁到官方 DSH；本轮的等待桩仅为隔离旧路径，不代表其替换完成。
