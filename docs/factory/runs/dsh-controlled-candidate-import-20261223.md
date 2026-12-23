# 后台生成候选受控写入真实作品正文

新增 `work_import_delegate_request(workId,edition,revision,delegateId)`，复用 `work.edit` 精确确认；插件现四读十一申请共十五项。主机 `/v1/works/import-delegate` 注入 `field:"delegateDraft"`。prepare 只接受当前账号已完成且 candidateSummary 非空、无控制字符、≤180非空白字的候选，拒绝截断，摘要完整展示旧→新修订、来源委托、不截断不改其他字段、重置未批准、不发布。

协调器目标投影 `digestText` 把精确候选摘要放入待授权 params.sourceSummary；摘要含 account/work/edition/revision/delegateId/sourceSummary/expectedRevision。确认前无写入。确认后主进程重读同委托，必须仍 completed 且 candidateSummary 精确等于确认时的 sourceSummary，再锁作品核对 revision，调用真实 editBilingualEdition 写正文，保存 r+1/unapproved；候选变化、状态变化、长度不合法或重放均拒绝，不截断、不重写。

## 验证

- 类型/Lint/构建通过，既有协调器9项回归通过。
- 真实开发 Electron：此前真实作品为“更克制的故事标题”、正文/标签已修改、r5 unapproved。模型实际先 delegates_list 找到已完成 R38，再 work_cards_list 核对 r5，申请导入。确认卡显示完整正文“DSH-AGENT-CREATED-R38”、来源R38、r5→r6、不截断不发布；点击前body不变。用户确认后真实 body成为精确候选、r6/unapproved，title/tags/cards保持；无额外交互模型请求；重放冲突仍r6；模型work_cards_list再读得到同一候选、unapproved、r6。最终69交互请求，每次15工具；后台官方5、旧0。既有所有链通过。
- 开发与重建未签名打包应用通过（最终记录）。没有新增单独导入协调器单测；本轮候选链正证据来自真实Electron与开发/打包回归，所有旧单测保持。
- 本轮 `cua.getCapabilities()` 仍 sessionLocked=true，只读查询后未执行任何UI/截图。

## 限制

仅原样导入不超过正文限制的已完成候选；不自动拆分/压缩/润色/覆盖草稿新作品、不发布。真实模型费用质量、旧外围迁移、签名安装与CUA终验未达。


## R45 协调器红绿补验

新增第10项单测：带空格 delegateId 必须 invalid_request；合法申请不调用不授权且 public包含完整候选；确认精确传入 sourceSummary/expectedRevision/字段与委托ID仅一次；兜底 write替代筛选拒绝保留其他行为。初跑暴露 delegateDraft 误用普通文本clean通过导致not_applicable，修正为委托字段仅ID格式校验并复跑全绿。
