# Change: 原生暂停等待步骤的界面反馈
## Why
原生暂停不中止已开始的付费步骤；业务记录立即 paused，界面只写“已暂停”会误导当前请求已停止。
## Capabilities
### New Capabilities
- `delegate-pause-feedback`: 根据真实 Harness paused 且步骤 running 投影等待态、轮询更新及真暂停/继续文案。
## What Changes
- tasks domain 新增 isNativePausePending/delegateStatusText；观察文本附等待当前步骤。
- TasksWorkspace 状态与暂停 toast 区分等待，且 paused pending 持续轮询到原生结算。
- 观察纯函数测试和完整验证；不新增后端接口。
## Impact
只改善可见反馈与轮询；真实 Electron 点击暂停未新增专项烟雾、真实供应商与新打包未验。
