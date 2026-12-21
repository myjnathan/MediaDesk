import {sidePage} from "./side-page.ts";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {app, BrowserWindow, dialog, ipcMain, safeStorage, shell, Notification, powerMonitor, Tray, Menu, nativeImage} from "electron";
import {ScheduleScheduler} from "../../../../packages/core/src/schedule/scheduler.ts";
import {resolveDataDir} from "../../../../packages/core/src/storage/storage-driver.ts";
import {createDesktopServices} from "./desktop-services.ts";
import {createElectronSessionCapture} from "./session-electron.ts";
import {resolveVaultPassphraseAsync} from "./vault-bootstrap.ts";
import {attachWebContentsSecurityGuards,validateIpcSender} from "./ipc-sender-guard.ts";
import {createLlmHandlers} from "./handlers-llm.ts";
import {createMcpHandlers} from "./handlers-mcp.ts";
import {creatorHandlers} from "./creator-tools.ts";
import {creatorAccountHandlers} from "./handlers-accounts.ts";
import {libraryHandlers} from "./handlers-library.ts";
import {libraryMigrationHandlers} from "./handlers-migration.ts";
import {workHandlers} from "./works.ts";
import {SUPPORTED_PLATFORMS} from "../adapters/platforms.ts";
import {ok,fail,isRecord} from "./ipc-result.ts";
import {DesktopLifecycle} from "./lifecycle-policy.ts";
import {BackgroundDelegateService} from "./background-delegate.ts";
import {createBackgroundDelegateRunner} from "./background-delegate-runner.ts";
import {StoryCheckpointStore} from "./story-checkpoint.ts";
import {currentCreatorAccountId} from "./creator-account.ts";
import {isDraftTarget} from "../../../../packages/core/src/studio/draft-first.ts";
import type {DesktopIpcDependencies,IpcHandlers} from "./ipc-types.ts";
function defaultPreloadPath(): string {
  const cjsPath = fileURLToPath(new URL("../preload/index.cjs", import.meta.url));
  if (fs.existsSync(cjsPath)) return cjsPath;
  return fileURLToPath(new URL("../preload/index.js", import.meta.url));
}

function windowBoundsPath(dataDir: string): string {
  return path.join(dataDir, "window-bounds.json");
}

function loadSavedWindowBounds(
  dataDir: string,
): { x?: number; y?: number; width: number; height: number } | null {
  try {
    const raw = fs.readFileSync(windowBoundsPath(dataDir), "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const width = typeof parsed.width === "number" && parsed.width >= 960 ? Math.round(parsed.width) : null;
    const height = typeof parsed.height === "number" && parsed.height >= 640 ? Math.round(parsed.height) : null;
    if (!width || !height) return null;
    const x = typeof parsed.x === "number" && Number.isFinite(parsed.x) ? Math.round(parsed.x) : undefined;
    const y = typeof parsed.y === "number" && Number.isFinite(parsed.y) ? Math.round(parsed.y) : undefined;
    return {
      width,
      height,
      ...(x !== undefined && y !== undefined ? { x, y } : {}),
    };
  } catch {
    return null;
  }
}

function saveWindowBounds(
  dataDir: string,
  bounds: { x: number; y: number; width: number; height: number },
): void {
  if (bounds.width < 960 || bounds.height < 640) return;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(windowBoundsPath(dataDir), JSON.stringify(bounds, null, 2), "utf8");
  } catch {
    // Non-fatal: ignore write permission issues when saving window geometry.
  }
}

function trayIcon(){
  const candidates=[path.join(app.getAppPath(),"build","icon.png"),path.join(process.cwd(),"build","icon.png")];
  if(process.resourcesPath)candidates.push(path.join(process.resourcesPath,"icon.png"));
  for(const candidate of candidates){
    if(!fs.existsSync(candidate))continue;
    const image=nativeImage.createFromPath(candidate);
    if(!image.isEmpty())return image.resize({width:16,height:16});
  }
  return nativeImage.createEmpty();
}

function createTray(onShow:()=>void,onQuit:()=>void):Tray|null{
  try{
    const tray=new Tray(trayIcon());
    tray.setToolTip("MediaDesk");
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:"显示主窗口",click:onShow},
      {type:"separator"},
      {label:"退出 MediaDesk",click:onQuit},
    ]));
    tray.on("click",onShow);
    return tray;
  }catch(error){
    console.warn("Tray unavailable:",error instanceof Error?error.name:"unknown");
    return null;
  }
}

export async function launchDesktopApp({rendererPath}:{rendererPath:string}){
  await app.whenReady();
  const test=process.env.MEDIADESK_E2E==="1";
  const dataDir=resolveDataDir();
  const pass=await resolveVaultPassphraseAsync({dataDir,safeStorage,lockedOnDecryptFailure:true});
  if(pass.locked)throw Error("本机凭据无法解锁，已停止启动以保护原数据。");
  const sessions=createElectronSessionCapture(await import("electron"))??undefined;
  const deps:DesktopIpcDependencies={
    ...await createDesktopServices({dataDir,vaultPassphrase:pass.passphrase,sessions}),
    revealPath:target=>{if(!test)shell.showItemInFolder(target)},
    openExternal:async url=>{if(!test)await shell.openExternal(url)},
    pickLibraryFolder:async()=>{
      if(test)return null;
      const result=await dialog.showOpenDialog({title:"选择只读授权的文件夹",properties:["openDirectory"]});
      return result.canceled?null:result.filePaths[0]??null;
    },
  };
  const notifyDesktop=(title:string,body:string)=>{
    if(!test&&Notification.isSupported())new Notification({title,body}).show();
  };
  const scheduler=new ScheduleScheduler({store:deps.schedule,notify:({title,body})=>notifyDesktop(title,body),accountId:()=>currentCreatorAccountId(dataDir)});
  scheduler.start();
  powerMonitor.on("resume",()=>void scheduler.tick().catch(console.error));
  const win=new BrowserWindow({
    width:1280,height:840,...(test?{}:loadSavedWindowBounds(dataDir)),minWidth:960,minHeight:640,
    show:!test,backgroundColor:"#f7f8fa",
    ...(process.platform==="darwin"?{titleBarStyle:"hiddenInset" as const,trafficLightPosition:{x:16,y:18}}:{}),
    webPreferences:{preload:defaultPreloadPath(),nodeIntegration:false,contextIsolation:true,webSecurity:true,sandbox:true},
  });
  const delegates=new BackgroundDelegateService({
    storage:deps.storage,
    checkpoints:deps.checkpoints??new StoryCheckpointStore(Date.now,deps.storage),
    accountId:()=>currentCreatorAccountId(dataDir),
    runner:createBackgroundDelegateRunner(deps),
    notify:({title,body})=>notifyDesktop(title,body),
  });
  let tray:Tray|null=null;
  const lifecycle=new DesktopLifecycle({
    e2e:test,
    window:win,
    saveBounds:()=>{if(!test)saveWindowBounds(dataDir,win.getBounds())},
    teardown:{
      stopScheduler:()=>scheduler.stop(),
      stopDelegates:()=>delegates.stopAll(),
      closeServices:async()=>{try{await deps.mcp.close()}finally{deps.storage.close()}},
      exit:()=>{tray?.destroy();tray=null;app.quit()},
    },
  });
  if(!test){
    tray=createTray(()=>{lifecycle.onTrayRestore()},()=>{lifecycle.onTrayQuit();app.quit()});
  }
  app.on("activate",()=>{lifecycle.onActivate()});
  app.on("before-quit",event=>{
    lifecycle.onBeforeQuit();
    if(lifecycle.teardownComplete)return;
    event.preventDefault();
    void lifecycle.onWindowClosed();
  });
  let focusEpoch=0;
  const interrupt=()=>{focusEpoch++;lifecycle.interrupt();if(!win.webContents.isDestroyed())win.webContents.send("workspace-interrupted")};
  win.on("blur",interrupt);
  win.on("hide",interrupt);
  win.on("minimize",interrupt);
  const focusToken=()=>!win.isDestroyed()&&win.isVisible()&&win.isFocused()&&!win.isMinimized()?focusEpoch:null;
  attachWebContentsSecurityGuards(win.webContents as unknown as Parameters<typeof attachWebContentsSecurityGuards>[0]);
  const handlers:Partial<IpcHandlers>={
    "web:side":sidePage(win),
    ...workHandlers(deps,focusToken),...creatorHandlers(deps),...creatorAccountHandlers(deps),...libraryHandlers(deps),...libraryMigrationHandlers(deps),...createLlmHandlers(deps),...createMcpHandlers(deps),
    "account:session":async input=>{
      if(!sessions||!isRecord(input))return fail("INVALID_PAYLOAD");
      const platform=SUPPORTED_PLATFORMS.find(x=>x.id===input.platform)?.id;
      if(!platform)return fail("INVALID_PAYLOAD");
      if(input.op==="open")return ok(await sessions.start(platform,{force:true}));
      if(input.op==="refresh")return ok(await sessions.refresh(platform));
      return ok(sessions.status(platform));
    },
    "schedule:local":async input=>{
      if(!isRecord(input))return fail("INVALID_PAYLOAD");
      try{
        const accountId=await currentCreatorAccountId(deps.dataDir);
        switch(input.op){
          case "new":
            if(typeof input.title==="string"&&input.title.trim()&&input.title.length<=120&&typeof input.time==="string")
              await deps.schedule.create({draftId:input.title.trim(),plannedAt:input.time,platform:"xiaohongshu",accountId});
            return ok(await deps.schedule.list(accountId));
          case "done":
            if(typeof input.id==="string")await deps.schedule.complete(input.id,accountId);
            return ok(await deps.schedule.list(accountId));
          case "list":
            return ok(await deps.schedule.list(accountId));
          case "delegate-list":
            return ok(await delegates.list());
          case "delegate-create":{
            let draftId=typeof input.draftId==="string"?input.draftId:"";
            let platform:unknown=input.platform;
            let scheduleItemId:string|undefined;
            if(typeof input.scheduleId==="string"&&input.scheduleId){
              const item=(await deps.schedule.list(accountId)).find(row=>row.id===input.scheduleId);
              if(!item)return fail("INVALID_PAYLOAD","未找到对应的排期记录。");
              draftId=item.draftId;platform=item.platform;scheduleItemId=item.id;
            }
            if(!isDraftTarget(platform))return fail("INVALID_PAYLOAD","请选择支持的目标平台。");
            await delegates.create({
              draftId,platform,
              ...(scheduleItemId?{scheduleItemId}:{}),
              ...(typeof input.candidateAlerts==="boolean"?{candidateAlerts:input.candidateAlerts}:{}),
            });
            return ok(await delegates.list());
          }
          case "delegate-pause":
          case "delegate-resume":
          case "delegate-revoke":{
            if(typeof input.id!=="string")return fail("INVALID_PAYLOAD");
            const updated=input.op==="delegate-pause"?await delegates.pause(input.id)
              :input.op==="delegate-resume"?await delegates.resume(input.id):await delegates.revoke(input.id);
            if(!updated)return fail("INVALID_PAYLOAD","未找到该后台委托。");
            return ok(await delegates.list());
          }
          case "delegate-alerts":{
            if(typeof input.id!=="string"||typeof input.candidateAlerts!=="boolean")return fail("INVALID_PAYLOAD");
            const updated=await delegates.setCandidateAlerts(input.id,input.candidateAlerts);
            if(!updated)return fail("INVALID_PAYLOAD","未找到该后台委托。");
            return ok(await delegates.list());
          }
          default:
            return fail("INVALID_PAYLOAD");
        }
      }catch(error){
        const message=error instanceof Error&&/^[一-鿿]/.test(error.message.trim())?error.message.trim():"排期操作未完成，请重试。";
        return fail("INVALID_PAYLOAD",message);
      }
    },
  };
  for(const [channel,handler] of Object.entries(handlers)){
    ipcMain.handle(channel,async(event,payload)=>{
      if(!validateIpcSender(event,win.webContents.mainFrame))return fail("UNAUTHORIZED_SENDER");
      try{return await handler(payload)}
      catch{return fail("INTERNAL_ERROR","操作未完成，请检查设置并重试。")}
    });
  }
  win.on("close",event=>{lifecycle.onWindowClose(event)});
  win.on("closed",()=>{void lifecycle.onWindowClosed()});
  await win.loadFile(rendererPath);
  void delegates.resumeOnLaunch().catch(error=>console.warn("Background delegates could not resume:",error instanceof Error?error.message:"unknown"));
}
