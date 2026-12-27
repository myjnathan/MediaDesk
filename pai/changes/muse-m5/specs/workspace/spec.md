# Workspace
## Purpose
作者能并行管理多个项目，按需使用扩展并保留原有创作上下文。主工作区的项目、作品、对话与当前资料有明确归属，随时可以返回同一篇正在创作的稿件。
## ADDED Requirements
### Requirement: M5.1 多项目
MediaDesk 必须直观展示当前项目和其他项目，隔离工作副本、会话及稿件。
#### Scenario: 两份同名稿件
- **WHEN** 作者打开两个项目并分别保存
- **THEN** 必须独立恢复作品且拒绝无效目录和空项目名
### Requirement: M5.2 历史
MediaDesk 必须将对话历史与全局面板分离。
#### Scenario: 查看历史
- **WHEN** 打开历史和设置后返回
- **THEN** 必须保留右侧作品和未发送输入
### Requirement: M5.3 扩展
MediaDesk 必须独立管理套件、技能、连接器与支持的插件。
#### Scenario: 授权与恢复
- **WHEN** 选择技能或未授权连接器
- **THEN** 必须能预览实际能力，缺依赖须明确提示，不可假报连接或发送
