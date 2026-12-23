# 左栏逐轮停止：中止官方运行并启动新会话继续

## 实现

`DshChatService.cancel()` 仅在 running 且有官方 supervisor 时生效，调用 supervisor.shutdown 中止 in-flight、关闭进程与模型连接；忽略停止期间的迟到通知，清 activity/error，保留已发送用户消息不伪造 assistant 或失败替身，settle 等 idle 的等待者并回 ready。停止后轮换 sessionId，下一次 send 自动创建全新官方 DSH runtime/session，只携带新输入；主机 UI 历史仍保留先前消息，不声称跨重启官方上下文续存。

IPC `dsh:chat {op:"cancel"}` 是窄操作，只调用注入主进程服务 cancel；关闭映射 DSH_UNAVAILABLE，其它错误通用 INTERNAL_ERROR。左栏 running 时的停止按钮替换禁用占位，成功显示“已停止当前回复；下一轮将启动新的官方运行时。”

## 验证

- IPC 新单测确认 cancel 只调用注入主机 cancel、false结果保留、closed映射与缺失运行时拒绝，不发送聊天文字。
- 真实 Electron 开发与重建未签名打包：发送 HOLD_R39，模型桩真实接收挂起请求；点击“停止当前回复”，实际 TCP socket 关闭（heldSocketClosed增加），宿主快照 ready/error null、最后消息是用户且无新 assistant，模型请求数不增。随后发送 AFTER_CANCEL_R39，新官方运行时真实重启、工具 works_list_recent 返回当前账号数据并生成专用回复；请求数40→42，交互最终42，原九工具/十工具业务链仍通过。
- 初跑发现复用旧 sessionId 新发送失败；轮换 sessionId 后通过，测试桩用跨请求状态返回专用回复。无残留进程。

## 边界

立即停止会中止整个官方运行时而非仅单工具，因此不承诺跨轮官方上下文保留，也不保证未知用量回滚；下一轮新会话只收新输入。未做停止中的授权确认回滚/审计，真实模型/供应商用量与质量、附件多会话、正式签名与CUA未达。
