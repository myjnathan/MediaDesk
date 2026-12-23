# Tasks
- [x] 14.1 只读 works.list 路由与宿主回调
- [x] 14.2 单测与真实 Electron 两轮普通回复/列表查询
- [x] 14.3 完整验证、归档与状态记录

证据：路由单测8/8（新增 works.list 空/多/越界/失败与零故事调用），宿主 works.ts 绑定既有 bilingual-list 成功回包摘要；真实 Electron smoke-assistant-chat 两轮：普通回答、模型选择只读作品查询均为无故事工具路由模型请求，列表为空且无保存/生成结果。完整verify8/8、243 tests（242 pass、1既有live skip）、lint/typecheck/knip通过；真实模型与安装版CUA仍未验。归档复核见 pai-state-check。
