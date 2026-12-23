# Agent 提议创建后台故事委托，真实官方DSH完成生成

新增受控写申请 `delegate_create_request(draftId,platform)` 与左栏“确认创建后台委托”。模型只能提议，不能自行启动计费/模型执行；协调器拒绝空白、前后空白、控制字符、超长标题与非法平台，核对当前认证账号。公开摘要说明：新建平台后台草稿执行，确认后启动官方DSH并可能产生模型用量，不发布、不自动批准。待授权动作 `delegate.create` 绑定账号、合成目标键和参数摘要（draftId/platform）。

用户点击确认后，`HostGrantLedger` 签发并立即消费一次，主进程调用现有 `BackgroundDelegateService.create()` 启动生产任务；返回必须实际为 active 才呈现成功。重放同 actionId 返回 REQUEST_CONFLICT，不能创建第二条。插件现共十项自有工具：四只读、六写申请。

## 验证

- 协调器新增第7项：创建申请无调用/无授权；确认只调用一次创建并回执 active；重放无效；非法控制字符串拒绝。
- 真实开发 Electron：模型直接调用 `delegate_create_request` 提议 R38，确认前真实委托列表不存在且无后台请求；左栏确认卡显示可能模型用量/不发布/不自动批准。点击后回执创建启动，真实生产列表 R38 最终 completed，candidateSummary 为 `DSH-AGENT-CREATED-R38`，后台官方请求4→5。确认和后台完成不新增交互模型调用；重放冲突且 R38 仅一条。随后模型调用 delegates_list 读到 completed 与候选。最终交互官方回合39、十项工具声明；其他 pause/resume/revoke/task.cancel/work.reorder 回归全部通过，旧后台请求0。
- 重建未签名打包应用同链通过（最终记录）。

## 边界

仅确定性回环模型；研究/外层旧journal checkpoint仍存，真实供应商用量/质量、批准改稿、逐轮取消、跨进程恢复、正式签名与CUA终验未达。
