# 受控标题改稿：字段与精确标题绑定，正文/卡片保持不变

## 实现

新增 `work_edit_title_request(workId,edition,revision,title)`，复用 `work.edit` 授权与确认；插件现四读九申请十三项。公开参数仅精确 xhs 作品、正整数 revision、1–40字无首尾空白/控制字符标题。主机 `/v1/works/edit-title` 固定注入内部 `field:"deckTitle"`，不信任模型自行声明字段。

协调器扩展已有 `proposeWorkEdit`：field body/deckTitle 二选一，参数摘要含 edition、field、revision、拟定 text/title、expectedRevision；公开确认不回显内部摘要/待授权。prepare 读真实作品，只提议与当前不同标题，确认卡显示旧→新修订和拟定完整标题、其他字段不变、批准重置未批准不发布。确认后真实 `editBilingualEdition({deckTitle})` 保存，r+1/unapproved；重复/版本变化失效。左栏统一“确认修改作品”，回执说明修改内容 r4、重置未批准、不发布。

## 验证

- 类型/Lint/构建通过，协调器既有9项通过（原正文参数显式 field:body）。
- 真实Electron前先把r2正文修改到r3 unapproved；再读真实title/r3，模型工具提议标题“更克制的故事标题”；点击前旧标题，确认后title更新、revision4、approval未批准，body/tags/cards完全不变，重放冲突仍r4，模型调用work_cards_list读到new title/unapproved/r4。最终58次交互请求且每次声明十三工具；后台官方5、旧0。完整已有链通过。
- 初跑发现标题路由没注入field导致invalid_request无确认，补主机固定标记；公开输出断言不泄漏field摘要后通过。
- 开发构建与重建未签名打包应用通过（最终记录）。
- 本轮再次只读查询 `cua.getCapabilities()`：sessionLocked=true，未执行任何UI/截图；人工CUA继续阻塞。

## 边界

仅人工确认标题或正文单字段覆盖，不是自动候选吸收/标签/卡片文案改稿或发布；真实模型/费用、旧外围迁移、签名安装与CUA终验未达。
