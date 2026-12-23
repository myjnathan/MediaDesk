# Change: 后台委托原生暂停与恢复映射
## Why
业务 pause 原先中止在途 worker 并产生 blocked/失败；方向要求接通 Harness 原生暂停、恢复与可观察状态。
## Capabilities
### New Capabilities
- `delegate-native-pause`: 暂停写原生 paused 保留在途步骤结算；恢复先 resumed 再继续，撤权取消 native 会话。
## What Changes
- 服务 pause 不 abort，调用 journal.pauseExisting；运行入口发现早到暂停则补 pause。
- 暂停期间允许已开始步骤读取 paused 委托并完成；已付费结果写 done checkpoint，不再误标取消/未知。
- 显式恢复先将 paused 快照 resume 为 running；撤权调用 cancelExisting。
## Impact
原生暂停等待在途步骤，不声称立即停止付费；界面即时状态仍是业务 paused。真实供应商与新打包未验。
