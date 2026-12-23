# Computer Use 原生实机受控写入复测：确认创建官方 DSH 后台委托

## 实机条件

`/tmp/cua-media-hold.mjs` 临时启动重建后的未签名打包 `release-dsh-bundle-smoke/mac-arm64/MediaDesk.app`：mkdtemp HOME/profile/data，回环确定性模型桩，隔离账号“CUA写入验收账号”与一条隔离作品“CUA写入隔离作品”；非正式用户数据、非真实平台账号。原生 CUA `listApps` 识别打包 identity；`app.show()` 后窗口真实 `isOnScreen:true,onCurrentSpace:true`。原生窗口截图2528×1659，输入/发送/确认由 CUA 窗口定向点击与 app.typeText/app.pressKey 完成；Playwright仅作启动夹具与轮询宿主记录，未点击确认或注入业务数据。

## 成功链

1. CUA 点击 Muse 输入框、键入普通短请求 `CREATE_DELEGATE_R38`、原生 Return。此前长中文带标记输入却获普通分支回复，未算写入成功；随后明确 ASCII 请求真实触发。
2. 左栏出现原生确认卡：标题 **创建后台委托「隔离委托甲-R38」**；正文“新建 xiaohongshu 后台委托草稿执行；确认后启动官方 DSH 并可能调用模型产生用量，不发布、不自动批准。模型只提出了申请，点击前没有更改任何内容。”按钮取消／确认创建。截图见 `evidence/cua-confirm-delegate-before-20261223.webp`。此时宿主夹具 `delegates=[]`。
3. 原生窗口定向合成点击按钮未触发，try 系统指针审批超时且未发送；改用已生效的窗口定向键盘：点击附近仅聚焦，原生 Tab 焦点环从取消到确认创建，截图 `cua-delegate-confirm-focus-20261223.webp`（焦点环真实在确认创建）；Return。
4. 原生回执“已创建并启动后台委托「隔离委托甲-R38」。下一轮读取会显示 active 或实际完成状态。”截图 `cua-delegate-confirmed-20261223.webp`。宿主取证 delegates=1、draftId隔离委托甲-R38、status **completed**、platform xiaohongshu、candidateSummary **DSH-AGENT-CREATED-R38**。
5. 再 CUA 键入 `CREATE_OBSERVE_R38` 回车；模型实际调 `delegates_list`，左栏回复 **ELECTRON-R38-CREATE-STATE=completed**。截图 `cua-delegate-observed-completed-20261223.webp`，SHA-256 e6d0788023eb472f1fee65d4a2975c7bd530809cf33a1241953062bb3fcefec0。

## 清理与限制

仅临时夹具进程及子树、打包应用、官方 DSH 进程终止；隔离 mkdtemp HOME、脚本日志临时文件删除。未提交推送、未触碰正式应用/数据。证据证明原生 CUA 可完成真实界面确认并触发隔离打包应用中生产官方 DSH 后台创建完成和状态再读；内容质量仍由确定性模型桩提供，不证明真实供应商模型、其它全部写确认的视觉操作、旧外围完全迁移、恢复或正式签名分发。
