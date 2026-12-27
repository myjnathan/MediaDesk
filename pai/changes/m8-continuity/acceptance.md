# M8 本机回归

以右侧目标平台的同一篇图文为验收对象。第一条路径中不预置、传递或解压文件。对话接入使用仅监听回环地址的测试服务，验证真实工具和应用的行为。离线服务不证明线上模型每次都能正确调用。发布平台使用隔离接收端，不登录、不发布。

## 直接交付

1. 先在右侧选 X，向 Muse 要一篇小红书知识卡。通过 `mediadesk_studio` 提交平台、标题、正文、话题与八条 `cards`。每项为标题、一个换行和说明，分别限 24 和 120 个字符。工作室本地排版，确认前核对主图、缩略图、文字与顺序。取消时原稿和文件数应不变。
2. 确认后右侧应显示小红书图文。翻页、放大、修改、重新进入，核对 8 张 1080 × 1440 图片及顺序。文字卡仅用于版式，不生成摄影素材。
3. 另一轮使用已有原图。传入按阅读顺序排列的 `images`，每项为会话目录内的相对路径。两种输入互斥，每次 1 到 12 张，已有附件与新增合计不超过 12。给旧稿补图须先查版本，更新同一条记录。模型传入归档文件、越界路径、重复图片或过期版本时停止。
4. 发布准备默认沿用该稿和顺序。先审阅再操作官网。模拟网页漏收一张、顺序错误、无法核实、已有内容或不在预期地址时，不把它报告为交接成功。平台接收到文件与正式发布分开记录。小红书、抖音和 X 有辅助填稿，其余后台为手动交接。真实登录、网络上传与正式发布不在本机通过范围。

## 工作区与应用

- 在编辑中打开项目文件夹，搜索子目录，点开图片，返回并检查临时稿。授权依据为当前项目的实际会话。用单独的旧工作目录重放历史资料场景，越界链接、损坏包、错误会话均应被拒绝。旧图包只提供主动打开和提取图片，默认排除总览。
- 从默认工作室创建命名项目，切回两轮。检查主应用 PID、两个项目分别未发送的文字、资料与版本。每个项目有独立渲染上下文和后端，切换复用已有窗口。窗口关闭和应用退出是不同动作。

## 复测入口

从仓库根目录执行。先按桌面构建说明生成本地包，将 `M8_APP_DIR` 设为包含 `MediaDesk Preview.app` 的绝对目录，`MUSE_DSH` 设为已准备的运行目录。建议依次运行桌面用例，测试使用临时用户目录。

```sh
pnpm run build
pnpm exec vitest run --maxWorkers=2 packages/client/ui-layout packages/client/ui-sidebar-files apps/desktop/tests/m8-workspace.host.spec.ts
node --experimental-transform-types --test apps/desktop/tests/m8-*.test.mjs apps/desktop/tests/m72-session-preview.test.mjs apps/desktop/tests/mediadesk-studio-transport.test.mjs apps/desktop/tests/muse-persona.test.mjs
M8_SOURCE=cards node apps/desktop/tests/m8-harness-images.offline.mjs
M8_SOURCE=existing node apps/desktop/tests/m8-harness-images.offline.mjs
node apps/desktop/tests/m8-session-files.offline.mjs
node apps/desktop/tests/m8-app-switch.offline.mjs
pnpm --dir apps/desktop exec electron tests/mediadesk-platforms.offline.mjs
```

## 版本保护

目标以 `03e2c6d7` 的 `docs/discovery` 整棵树为基线。保留该提交的祖先关系。合入前验证目录树、工作区清洁状态、打包产物和针对候选提交的独立回执。回退时优先保留项目资料，使用先前的应用副本，不自动覆盖项目数据。
