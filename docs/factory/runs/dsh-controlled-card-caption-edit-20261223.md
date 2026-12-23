# 受控单卡文案改稿
新增 work_edit_card_caption_request(workId,edition,revision,cardId,caption)，复用work.edit授权；插件共十六工具（四读十二申请）。主机路由edit-card-caption固定field caption；协调器绑定edition/field/revision/cardId/caption/expectedRevision。prepare用真实editBilingualEdition预览校验不写入，确认卡显示卡片ID、拟定文案、r6→r7、其他卡片及标题/正文/标签不变、重置未批准、不发布。确认后重读锁/修订并真实保存。
真实开发与重建未签名打包Electron：模型work_cards_list读取第一卡真实id/caption/r6后申请；确认前旧文案，确认后仅第一卡文案更新、r7/unapproved，其余卡片、标题、正文、标签不变，重放冲突仍r7，模型再读新文案。最终74次交互请求、16工具声明；后台官方5旧0；既有全业务链通过，无错误残留。未新增独立协调器单测；既有10项回归保持。
CUA只读getCapabilities仍sessionLocked=true，未UI/截图。限制：人工确认单卡文案覆盖，不是自动拆分候选或发布；真实模型质量费用、旧外围/签名分发未达。
