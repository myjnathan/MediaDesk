# Alca 海雀 · M12 R3 本机验收记录

2026-12-29，macOS arm64。基线 `62fb18c4`，工作台实现 `6c5290ce`，交付代码 `c41e9e52`。本轮范围见 [设计与验证矩阵](design.md) 和 [工作包](tasks.md)。独立复核通过本地成品，尚未做真实用户产品验收。

## 从哪里开始

打开应用程序中的 Alca。在示例图文上输入「第 3 张调暖一点」，核对原图，再采用到暂存稿。点击下一张后直接按键盘左右键。点文件入口，在右侧打开本机图片、Word 或 PDF，再回到创作台。导入 MP4 后试「剪掉开头 2 秒」，用入点和出点微调。采用修改会建立副本，保存版本后可选平台、改文案、存到运营日历。计划只在本机记录。

## 验收与反例

| 工作包 | 实测内容 | 边界 |
| --- | --- | --- |
| W 工作台 | 首次进入、资料索引、暂存、版本和日历。两个项目来回切换保留页面。会话在本机流式回复逆序完成时仍能切换，分别保留内容 | 本机回放不能证明外部模型速度或真实历史规模下的表现 |
| F 右栏 | 从会话链接、文件条和文件树打开 JPG、DOCX、PDF、Markdown。对照指定文字和画面。分栏、导入图片、回到创作、切换会话后核对归属 | 未穷举原生插件和文档格式 |
| M 图文 | 八张图交接先拒绝再采用，核对生成的 PNG、排序、键盘翻页、重启与准备。十号包会在点下一张后丢失焦点。新增回归后只替换图片，保留导航按钮 | 提示词使用本地支持的操作。超出范围的重绘留在未发送的对话中 |
| M 视频 | 18 秒有声 MP4，剪掉 2.5 秒后为 15.5 秒。原片第 6 至 9 秒减至半速，得到 18.5 秒。重启后改为删掉同一段，得到 12.5 秒。核对各副本两条音画轨道时长和二次重启后的素材 | 暂存恢复依赖原件和记录。未采用的修改、撤销栈及未发文字不保证跨进程恢复 |
| P 运营 | 同题图文、视频单独保存和关联。两个平台分别保留副本，准备页核对选中的成片。账号切换用组件测试验证 | 不含实际登录、迁移、上传或发送 |
| V 验证 | 5 项类型检查、341 文件 5,161 条前端及快捷键用例、94 条桌面用例通过。独立复测 11 条桌面旅程及焦点专项 | 测试仅限涉及模块。尚有局部间距和入口布局与原型不同 |

长时间驻留使用安装版 `6c5290ce`。22,110 秒内 314 轮往返、628 次内容核对，无页面重载。已载入项目可见的 P95 为 67 毫秒，会话选中 P95 为 76 毫秒。计时到页面可见或会话选中为止。首次创建项目约 1.52 秒。没有把这些数值当成新包或所有项目的加载保证。

## 工件与复现

- 安装位置为 `/Applications/Alca.app`，应用标识为 `com.myjnathan.alca.preview`，本机临时签名。使用核验的 M11 运行时重新编译受影响模块并比对归档。安装包内 app.asar 的 SHA-256 为 `551b45455e0cb8903a5c52a0c0c7ab14e7c735eb8777c14520a092d327e99d29`。
- 项目同级的 `alca-design/M12-engineering/` 保留开发日志 SESSION.md、交互图册 review/index.html、v11-gate4.json、candidate11/receipt.json、install11.log 与离线运行记录。临时测试资料不进入仓库。
- 回退时退出 Alca，启动保留的 MediaDesk。也可恢复本次更新前的 before11/Alca.app。不要用旧版写入新版资料目录，旧版保存设置可能丢弃新增排期字段。未复制旧项目、会话、登录或模型配置。
- Mac 上从仓库根目录运行下列命令。桌面场景需要已安装的本机包、FFmpeg 和 ffprobe。使用合成资料和独立临时目录，不向平台发送。

```sh
pnpm run typecheck
pnpm exec vitest run packages/client/ui-{layout,workspace,theme,sidebar-right,sidebar-files,sidebar-terminal,conversation,chat,brand-official,sidebar-documentpreview}/tests packages/client/{web,locale}/tests apps/desktop/tests/keyboard.spec.ts --maxWorkers=2
node --test apps/desktop/tests/{mediadesk*,m12-media,m11-switch,m5-projects,m72-session-preview,m8-*,studio-*}.test.mjs
codesign --verify --deep --strict /Applications/Alca.app
shasum -a 256 /Applications/Alca.app/Contents/Resources/app.asar
node apps/desktop/tests/m12-workbench.offline.mjs /Applications/Alca.app
```

最终安装路径复测 11/11。12 张图中只改变第三张，重启后逐图比对一致。小红书和抖音两份本地计划均引用同一份 12.5 秒成片。另连续切换 320 轮共核对 640 次文件，项目可见及会话选中 P95 分别为 46、76 毫秒。测试完成后退出阶段出现连接关闭和图形告警，待跟踪。前一安装包续剪偶发的资源读取错误在本次复测中未复现，未确认根因。
