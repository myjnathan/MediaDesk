# 受控单卡标题改稿
新增 work_edit_card_title_request，复用 work.edit 精确授权，插件共四读十三申请十七工具。主进程路由固定 field cardTitle；协调器绑定 edition/revision/cardId/title/expectedRevision。准备阶段用真实 editBilingualEdition({title,source:"manual"}) 无写入预览校验，确认卡显式说明仅本次人工确认可改目标卡片标题，其他字段不变、r7→r8、批准重置未批准、不发布。确认后锁内核对修订并真实保存，重放拒绝。
开发与重建未签名打包 Electron：模型 work_cards_list 读真实卡片ID/题目/r7；确认前原题，确认后仅目标卡片标题“新的卡片标题”变化、r8/unapproved，目标卡文案、其他卡、作品标题/正文/标签不变；重放冲突仍r8；模型再读新题。最终79次交互请求，每次17工具；后台官方5旧0，既有全链通过，无错误残留。
CUA只读仍 sessionLocked=true，未UI/截图。限制：人工确认单卡标题覆盖，不批量/发布；真实模型、旧外围、签名分发未达。
