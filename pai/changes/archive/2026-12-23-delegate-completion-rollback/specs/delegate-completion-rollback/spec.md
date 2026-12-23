# delegate-completion-rollback Specification

## Purpose

Prevent a failed completion persistence from being silently re-saved as completed by the stop path, preserving honest observable status and recoverable reminder delivery.

## ADDED Requirements

### Requirement: 完成状态写盘失败必须恢复内存并报告停止错误

`#complete` 写入 completed/alertPending 抛错时 SHALL 恢复原 status、updatedAt、lastError、alertPending 并重抛；不调用提醒。Runtime stop MUST 将恢复后的 active 保存为 stopped 与错误原因，不把失败完成状态静默提交。

#### Scenario: 事务写入首次失败

- **WHEN** 包装存储令首次 status completed 写入抛错，完成 draft 后等待空闲
- **THEN** list 记录 stopped、lastError 含该错误、候选投影保留、无 alertPending，notify 0；成功写出的早期步骤/检查点保留

### Requirement: 失败后重启安全恢复并只提醒一次

新服务 resumeOnLaunch SHALL 零 runner 重跑完成 Harness/检查点复用，随后完成并投递相同稳定提醒 ID，清除 pending 记录 alertedAt。

#### Scenario: 第二服务恢复

- **WHEN** 修复存储后新服务 resumeOnLaunch
- **THEN** 委托 completed、候选标题保留、alertPending 清除，通知数组恰为 background-delegate:<id> 一次
