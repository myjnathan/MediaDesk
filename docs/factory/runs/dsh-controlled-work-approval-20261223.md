# 受控批准作品修订；Computer Use 阻塞记录

## 批准动作

新增 `work_approve_request(workId,edition,revision)` 与左栏“确认批准作品版本”。只读 work_cards_list 已提供真实 edition revision/approval，模型可据此提出精确修订；协调器验证 revision 正整数、当前账号、当前版本匹配且未批准，其他待确认不可替换。确认前不调用批准服务或签发授权。

用户确认卡显示“批准作品「…」…版本 r2”，说明只标记批准供后续作者流程，不改标题/正文/卡片、不发布。确认后 HostGrantLedger 对 `work.approve` 及账号/作品/参数摘要签发并立即消费一次，调用既有纯 `approveEdition` 并在作品锁内保存，返回 approval=approved 且 revision 不变；重放/过期/账号切换失效，状态已批准或版本变更不适用。插件现四读七申请共十一项；官方原生仍禁。

### 验证

- 协调器新增第8项：版本3不适用；申请不改变未批准状态、不签发；确认只调用一次并 approved；重放无效。
- 真实开发/打包Electron：此前卡片重排使甲作品 r2 仍未批准。模型经 works_list_recent → work_cards_list 得到真实 r2，再申请批准；点击前未批准。点击左栏确认后真实 approval=approved、revision仍2，标题/正文/按卡ID文案完全相同；无额外交互模型调用；同 actionId重放冲突；模型再读 GET work_cards_list 得 approved:r2。最终48次交互请求、每次11工具；原R25-R39链及后台官方请求5/旧0保持。

## Computer Use 阻塞

已加载 computer-use 技能并调用 `cua.getCapabilities()`：macOS、accessibility/screenRecording true、systemInput true，但 `sessionLocked: true`；listApps未发现 MediaDesk。按规则会话锁定时停止所有 UI 动作，未做人工点击/截图，也未解锁或绕过。解锁桌面后需在隔离 MediaDesk 实例进行真实 CUA终验并保留截图；本轮仅Playwright真实Electron证据。

## 剩余

批准是本地作者流程标记，不代表平台发布或内容合规；真实模型、批准后发布路径、改稿建议、多阶段创作、旧外围迁移、签名分发与人工CUA未达。
