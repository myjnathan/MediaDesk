# delegate-production-worker Specification

## Purpose

Run production background delegate steps through a packaged real worker and host-owned allowlisted capability while binding exactly one authorized step and minimizing worker filesystem reads.

## ADDED Requirements

### Requirement: 生产后台配置真实 worker 入口并随构建打包发布

Electron shell MUST 注入生产 worker；构建 SHALL emit 主进程旁 worker 资产并列入 extraResources；缺失/无效 entry MUST 在任何真实 runner 调用前停止委托并报告错误。未配置入口的测试直调路径 SHALL 仅作显式对照，不冒充生产 worker。

#### Scenario: 正常与坏入口

- **WHEN** 真实 BackgroundDelegateService workerEntry指向生产 source/打包资源，或指向不存在文件
- **THEN** 正常路径真实 worker 完成 research→draft且宿主runner收到prior；坏入口 runner调用0且委托 stopped

### Requirement: 生产能力绑定单一步骤、仅一次调用且返回宿主可信结果

宿主 handler MUST 在 runner 前重验 requested step 等于外层步骤，仅允许一次调用；MUST 重读活动委托/账户并从宿主检查点取 prior。父进程 MUST 忽略 worker stdout 业务对象，只返回已成功完成的宿主结果；错配/重复/未完成 MUST 失败而非投影。

#### Scenario: 恶意 worker

- **WHEN** 恶意 worker 先请求 draft 再请求 research，或连续两次请求 research，或篡改 stdout 对象
- **THEN** 错配 runner0/known INVALID_STEP；重复 runner1且 DUPLICATE_CALL unknown；合法一次调用返回宿主结果而非篡改对象

### Requirement: 生产 worker 不继承工作区读取权限并可取消

生产 runHarnessWorker MUST 设置 allowWorkspaceRead=false，只保留 entry读取；MUST 保留桥能力 IPC。暂停 MUST 终止 worker 并向宿主真实 runner传播 abort，取消计费检查点且 Harness 记录 known cancellation。

#### Scenario: 最小权限与暂停

- **WHEN** allowWorkspaceRead=false 运行桥或直读工作区文件；后台暂停真实生产 worker 的 draft能力
- **THEN** 桥成功而直读文件 ERR_ACCESS_DENIED；暂停后宿主模型收到 abort、draft checkpoint cancelled、步骤 failed known

### Requirement: 剩余边界如实声明

文档 MUST 标注本切片仅后台生产 worker，故事仍 host runner；Node权限不限制 worker自有网络，桌面状态与最终打包后后台实测留后续。

#### Scenario: 生产接线边界

- **WHEN** 检查构建清单、shell、故事调用与文档
- **THEN** 后台有明确 workerEntry/打包资源与实测，故事未声明 worker完成，网络/桌面/外部验收边界仍明示
