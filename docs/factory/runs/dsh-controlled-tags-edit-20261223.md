# 受控话题标签改稿：精确数组绑定、版本递增与批准重置

## 动作

新增 `work_edit_tags_request(workId,edition,revision,tags)`，复用 `work.edit` 精确一次性授权；插件现四读十申请共十四项。主机 `/v1/works/edit-tags` 固定注入 `field:"tags"`，模型只提交观察到的正修订和1–8个去首尾空白/无控制字符/无前导#/每个≤24字标签。确认展示完整中文标签列表与旧→新修订，其他字段不变、重置未批准、不发布。授权摘要绑定 edition、field、revision、完整tags数组和expectedRevision。确认前不签发不保存；确认后作品锁内校验并调用真实 `editBilingualEdition({tags})`，由真实 normalizeTags 进一步验证，保存 r+1/unapproved；重复失效，不修改标题/正文/卡片、不发布。

## 验证

- 类型/Lint/构建通过，既有协调器9项回归通过。
- 真实开发 Electronics：改稿完成后 title“更克制的故事标题”、新正文、r4 unapproved。模型 work_cards_list 读真实tags/r4，申请新标签（克制表达、真实故事）；左栏确认前旧tags不变，确认卡准确展示新标签/ r4→r5。确认后真实 tags更新、r5 unapproved，title/body/cards保持，请求数61无额外模型；重放冲突仍r5；模型再读收到新tags、unapproved、r5，最终63交互请求，每次14自有工具；后台官方5旧0。全部既有链通过。
- 初测卡标题断言沿用旧作品标题失败，实际产品正确显示已改后的“更克制的故事标题”；修正验收期望重跑通过，未放宽产品校验。
- 开发构建与重建未签名打包应用通过（最终记录）。
- 本轮只读 `cua.getCapabilities()` 仍 sessionLocked=true，未执行UI或截图。

## 限制

仅人工确认的标签数组覆盖，非自动候选吸收/批量或发布；真实模型质量费用、旧外围迁移、签名安装与CUA终验未达。
