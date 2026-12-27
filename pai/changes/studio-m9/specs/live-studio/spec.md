## Purpose

让每天创作的作者在同一个桌面项目连续处理对话生成的文件、可修改的多图作品和不同平台的内容交接，随时回到正在处理的稿件，保留已保存版本与未提交的临时修改。

## ADDED Requirements

### Requirement: 会话文件直接可见

The client MUST display the active session's accessible files on entry without a directory prompt and isolate late results.

#### Scenario: 切换项目

- **WHEN** 作者从已有文件的会话切到空项目
- **THEN** 上一项目的文件立即消失，空项目展示空状态，切回原会话可再次直接打开文件

### Requirement: 右侧直接编辑

The studio MUST keep the right pane editable and avoid blocking preview dialogs.

#### Scenario: 检查八张图

- **WHEN** 作者预览多图作品并修改标题、正文和话题
- **THEN** 同屏可翻图、核对、修改和保存，切走后可恢复，原始文件保留

#### Scenario: 文件缺失

- **WHEN** 作者选择失效链接或无权读取的文件
- **THEN** 显示可操作的内联提示，允许重试和回稿，无跨项目回退

### Requirement: 平台交接

The desktop MUST distinguish editable content, local preparation, authorization and verified platform delivery.

#### Scenario: 未连接的账号

- **WHEN** 作者查看抖音小站或其他平台工具而本地工具或账号尚未就绪
- **THEN** 显示所需条件和下一步，保留当前内容，不执行发帖或默装软件
