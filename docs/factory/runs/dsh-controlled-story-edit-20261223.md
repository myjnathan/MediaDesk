# 受控真实故事改稿：精确正文绑定、修订递增与批准重置

## 动作

新增 `work_edit_body_request(workId,edition,revision,text)`，插件现四读八申请共十二项。只读 `work_cards_list` 的 xhs 投影增补真实 title/body/tags（原已有 revision/approval/cards），模型可先读当前正文与修订再提议。

协调器验证非空无首尾空白、无控制字符、非空白≤180字、仅 xhs、正整数 revision。prepare 核对当前账号/作品/精确修订并生成确认摘要，包含旧→新修订号、明确拟定完整正文、其他字段不变且批准重置未批准、不发布。待授权 digest 覆盖账号、作品、edition/revision/text/expectedRevision；revision 和 text 均精确绑定。确认前无写入/无授权消费。

用户确认后 HostGrantLedger 对 `work.edit` 一次性签发并立即消费；主进程在作品锁内重读校验，调用真实 `editBilingualEdition`，成功后保存 revision+1、approval=unapproved，其余标题/标签/卡片原样。状态错误/版本变化/重复不再写。

## 验证

- 协调器第9项红绿：非法空白拒绝；proposal含拟定全文但不写不授权；确认只调用一次精确参数；重放无第二次。
- 真实 Electron 链路：批准后甲作品 r2 approved，模型读真实正文与 r2，申请显示拟定全文和新修订 r3；点击前旧正文。点击后真实 body 新文案、r3/unapproved，title/tags/cards 相同，receipt 明确 r3/重置未批准；重放冲突且仍r3，模型再读得新正文与 unapproved:r3。原改稿前初测因 digest params 漏 edition 导致确认未保存且无回执，已补绑定并重跑。
- 开发构建与重建未签名打包应用通过（最终记录）。完整业务回归保留：停止后新会话、后台创建/暂停恢复完成、撤销、取消、卡片重排、作品批准。
- 本轮再次调用 `cua.getCapabilities()` 得 `sessionLocked:true`，只读状态未执行任何 UI/截图；Computer Use终验仍待解锁。

## 限制

改稿为明确人工确认的正文覆盖，不是自动候选吸收或发布；不改标题/标签/卡片、不发布、真实模型与费用质量未验，旧外围仍需迁移，正式签名分发未达。
