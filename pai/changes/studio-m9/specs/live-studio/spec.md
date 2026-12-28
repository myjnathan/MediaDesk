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

### Requirement: 同窗口项目与审阅交接

The studio MUST preserve a single native workspace and never submit a post.

#### Scenario: 项目来回切换

- **WHEN** 作者在 A 写入草稿后新建或切入 B 再回来
- **THEN** 原窗口不变，A 页面未重新加载，两个项目分别保留未发送输入，不能读到彼此的文件或平台

#### Scenario: 准备十站内容

- **WHEN** 作者审阅对应的稿件并主动确认交接
- **THEN** 在站点编辑器只处理支持的素材与空字段，核对后将最后点击交给作者。登录、错误页面、原有内容、缺附件和无法回读均停止并提供恢复方式

#### Scenario: 方向回复中提及新项目并要求知识卡

- **WHEN** 作者先说「新建一个项目，介绍腔镜手术机器人」，再回复受众、平台与角度、三张知识卡并要求核对新项目
- **THEN** 首轮不得创建或调用电脑操作。回复后展示项目名、文案、卡片供确认。取消不落盘。确认后仅目标项目获稿，文案和卡片顺序可复核。拒绝路径和不完整入稿，不自动发布。

#### Scenario: 同稿转到另一个平台

- **WHEN** 作者要求同一篇用于多个平台，并确认新项目首稿
- **THEN** 回执只声明实际完成的首稿，并说明如何在新项目选择平台。同一轮不得继续读写原项目。切换平台保留图文和排列，未经确认不发布。

#### Scenario: 登录后回到创作者首页

- **WHEN** 抖音登录回到创作者首页，作者再次交接同一份已审阅稿件
- **THEN** 首次选图前可在原窗口回到上传页。已选择过附件、已交接、非官网、登录页及已打开的编辑页均不得被重载或重复上传。

#### Scenario: 官网采用富文本空段与压缩过的文字卡

- **WHEN** 三张已审阅知识卡进入官网，正文与话题间有空段，平台缩放图片
- **THEN** 按可见段落内容和缩略图顺序核对，不重发。少字、错序、重复或无法识别的页面不得提示核对成功。

#### Scenario: 双站官网在右侧显示

- **WHEN** 作者从工作室打开小红书、抖音后台或已审阅的图文
- **THEN** 官网在当前窗口右侧显示，左侧和对话仍可操作。返回不丢网页，切项目不串页，显式关闭与仅收起分开，绝不替作者发布。

#### Scenario: 12 张卡片超过工具确认时间

- **WHEN** 同一项目新图文等待确认超过工具时限
- **THEN** 提案不被示例取代，明确未保存，作者可以就地确认保存完整图文。原调用不得复活，取消不写入，切换和重启后保留已保存稿及顺序。

#### Scenario: 首次打开与切回

- **WHEN** 作者从左栏打开另一个项目再切回
- **THEN** 立即响应，普通项目不因没有活跃会话多等固定时长，前台就绪才允许写入。首次打开与热切换分别测量。
