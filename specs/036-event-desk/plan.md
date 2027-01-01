# G0–G3 · 增量能力
本机单工作树，同一规格 SHA 并行分文件，主工位负责入口、IPC、文件授权和集成。先红后绿，单元 + 独立浏览器与真实解码。回退按提交撤销新增模块，不碰用户素材。禁止共享模型和账户，缺依赖停相应路径。每人一个切片最多两轮修复，不操作社交平台。

## 接口（时间全部用秒）
- 桌面 apps/desktop/src/event-engine.ts 导出 inspectSource(path:string): Promise<{duration:number;video:boolean;audio:boolean;silences:{start:number;end:number}[]}>，transcribe(path:string): Promise<string> 返回 SRT，renderEvent(clips:{path:string;start:number;end:number}[],format:'wav'|'mp3'|'mp4',dest:string):Promise<void>。仅主进程选择的绝对路径，输出新文件。ffmpeg、ffprobe 与本地模型，严格限制协议。独立命令行测试。
- packages/client/ui-layout/src/client/event-plan.ts 导出类型 Cue={id:string;source:string;start:number;end:number;text:string;speaker:string}，parseCues(srt:string,source:string,duration:number):Cue[]，analyse(cues:Cue[]):{chapters:{title:string;cueId:string}[];highlights:string[]}，edition(title:string,cues:Cue[]):{radio:string;red:string;douyin:string;article:string;cover:string;srt:string}。highlights 为 id，srt 按入参重排时间。纯函数。
- 同目录 EventDesk.tsx 导出 EventDesk({scope,onClose,onDraft}:{scope:string;onClose:()=>void;onDraft:(channel:'小红书'|'抖音'|'公众号',title:string,body:string,photos:File[])=>void})。同目录 event-bridge.ts 由集成者提供，导出 async inspect(file:File) 返回 inspectSource 结果，transcribe(file:File) 返回 SRT，render(clips:{file:File;start:number;end:number}[],format:'wav'|'mp3'|'mp4') 返回 {name:string;url:string} 由 UI revokeObjectURL。用浏览器 File 和 URL.createObjectURL 预览。手改与选择在 scope 下保存，重开需重新关联原件。CSS Modules。

## M41.1 增量
沿用 737ed80 产品、e67f332945 本地文档。T049 按 scope 限量复用 File 引用，重建对象 URL，按文件可读性独立恢复，绕开已撤销引用。异步结果不得覆盖新选择。T050 验证浏览器只读句柄与 Electron 原生路径兼容后再做重启持久化。禁止将任意路径交渲染端打开。T051 两小时样本在首中尾各切两秒，反排导出偏差小于 100ms，验证变更拒绝与三端草稿。回退仅撤销新增变更，旧稿结构可读。前置 L1 文件可读性与作用域，L2 无头切换与重联，L3 隔离候选，最多两轮返修。
