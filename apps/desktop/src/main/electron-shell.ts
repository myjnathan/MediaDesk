import {sidePage} from "./side-page.ts";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {app, BrowserWindow, dialog, ipcMain, safeStorage, shell, Notification, powerMonitor, Tray, Menu, nativeImage, WebContentsView, session as electronSession} from "electron";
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
import {workHandlers} from "./works.ts";
import {SUPPORTED_PLATFORMS} from "../adapters/platforms.ts";
import {ok,fail,isRecord} from "./ipc-result.ts";
import {DesktopLifecycle} from "./lifecycle-policy.ts";
import {BackgroundDelegateService} from "./background-delegate.ts";
import {createBackgroundDelegateRunner} from "./background-delegate-runner.ts";
import {StoryCheckpointStore} from "./story-checkpoint.ts";
import {currentCreatorAccountId} from "./creator-account.ts";
import {createDesktopNotifier} from "./desktop-notification.ts";
import {isDraftTarget} from "../../../../packages/core/src/studio/draft-first.ts";
import type {DesktopIpcDependencies,IpcHandlers} from "./ipc-types.ts";
import {HostGrantLedger} from "../../../../packages/core/src/agent-host/grant-ledger.ts";
import {dshChatHandlers,createStructuredCandidateHandlers} from "./handlers-dsh-chat.ts"; import {createDshWorkbenchHandlers} from "./handlers-dsh-workbench.ts"; import {createDesktopDshWorkbench} from "./dsh-workbench-bootstrap.ts";
import {createConfiguredDshChat,resolveDshRuntimePaths} from "./dsh-chat-runtime.ts"; import {createDshStoryTool} from "./dsh-story-tool.ts";
import {readChatArtifact} from "./chat-artifacts.ts"; import {renderIllustrationToArtifact} from "./illustration-render.ts";
import {getProviderSecret,listLlmProviders} from "./llm-provider-store.ts";
import {DshActionCoordinator} from "./dsh-action-coordinator.ts";
import {loadBilingualDocument,saveBilingualDocument,withBilingualDocLock} from "./bilingual-store.ts";
import {approveEdition,editBilingualEdition,reorderEditionCard} from "./bilingual-editions.ts";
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
    console.warn("Tray unavailable:",error instanceof Error?error.name:"unknown"); return null;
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
  const notifyDesktop=createDesktopNotifier({
    disabled:test,
    supported:()=>Notification.isSupported(),
    show:(title,body)=>{new Notification({title,body}).show();},
  });
  const hostGrants=new HostGrantLedger(); const scheduler=new ScheduleScheduler({store:deps.schedule,notify:({title,body})=>notifyDesktop(title,body),accountId:()=>currentCreatorAccountId(dataDir)});
  scheduler.start();
  powerMonitor.on("resume",()=>void scheduler.tick().catch(console.error));
  const win=new BrowserWindow({
    width:1280,height:840,...(test?{}:loadSavedWindowBounds(dataDir)),minWidth:960,minHeight:640,
    show:!test,backgroundColor:"#f7f8fa",
    ...(process.platform==="darwin"?{titleBarStyle:"hiddenInset" as const,trafficLightPosition:{x:16,y:18}}:{}),
    webPreferences:{preload:defaultPreloadPath(),nodeIntegration:false,contextIsolation:true,webSecurity:true,sandbox:true},
  });
  const dshPaths=resolveDshRuntimePaths({isPackaged:app.isPackaged,resourcesPath:process.resourcesPath});
  const activeLlm=listLlmProviders(deps.vault).providers.find(provider=>provider.isActive);
  const activeSecret=activeLlm?getProviderSecret(deps.vault,activeLlm.id):"";
  const officialDraft=dshPaths&&activeLlm&&activeSecret.trim()?{dataDir,paths:dshPaths,provider:activeLlm,secret:activeSecret}:null;
  const delegates=new BackgroundDelegateService({
    storage:deps.storage,
    checkpoints:deps.checkpoints??new StoryCheckpointStore(Date.now,deps.storage),
    accountId:()=>currentCreatorAccountId(dataDir),
    runner:createBackgroundDelegateRunner(deps,officialDraft),
    notify:(alert)=>notifyDesktop(alert.title,alert.body,alert.id),
  });
  const delegateView=(delegate:{id:string;draftId:string;platform:string;status:string})=>({id:delegate.id,draftId:delegate.draftId,platform:delegate.platform,status:delegate.status});
  const dshAction=dshPaths&&activeLlm?new DshActionCoordinator({
    ledger:hostGrants,
    currentAccountId:()=>currentCreatorAccountId(dataDir),
    findDelegate:async(id)=>{const found=(await delegates.list()).find(delegate=>delegate.id===id);return found?delegateView(found):null},
    pauseDelegate:async(id)=>{const updated=await delegates.pause(id);return updated?delegateView(updated):null},
    resumeDelegate:async(id)=>{const updated=await delegates.resume(id);return updated?delegateView(updated):null},
    revokeDelegate:async(id)=>{const updated=await delegates.revoke(id);return updated?delegateView(updated):null},
    createDelegate:async(_id,rawParams)=>{
      if(!rawParams||typeof rawParams!=="object")return null;
      const params=rawParams as Record<string,unknown>;
      const created=await delegates.create({draftId:String(params.draftId),platform:params.platform==="x"?"x":"xiaohongshu"});
      return delegateView(created);
    },
    findSchedule:async(id)=>{const accountId=await currentCreatorAccountId(dataDir);const found=(await deps.schedule.list(accountId)).find(item=>item.id===id);return found?delegateView(found):null},
    cancelSchedule:async(id)=>{
      const accountId=await currentCreatorAccountId(dataDir);
      const found=(await deps.schedule.list(accountId)).find(item=>item.id===id);
      if(!found||found.status==="completed")return null;
      return await deps.schedule.remove(id,accountId)?{...delegateView(found),status:"cancelled"}:null;
    },
    prepareWorkReorder:async(input)=>{
      const workId=String(input.workId);const cardId=String(input.cardId);const edition=input.edition==="x"?"x":"xhs";
      const delta=Number(input.delta);const accountId=await currentCreatorAccountId(dataDir);
      const doc=await loadBilingualDocument(dataDir,workId,accountId);
      if(!doc)return null;
      const source=edition==="x"?doc.x:doc.xhs;
      if(edition==="x"&&!doc.x.includeCards)return null;
      const cards=source.cards;const index=cards.findIndex(card=>card.id===cardId);const targetIndex=index+delta;
      if(index<0||targetIndex<0||targetIndex>=cards.length)return null;
      const label=edition==="xhs"?"小红书图文":"X";
      return {id:doc.id,draftId:doc.xhs.title||doc.goal,platform:label,status:`r${source.revision}`,revision:source.revision,
        detail:`作品版本 ${label} r${source.revision} · 将第${index+1}页「${cards[index].title}」向${delta>0?"下":"上"}移动${Math.abs(delta)}位至第${targetIndex+1}页，与「${cards[targetIndex].title}」交换；只改页序，不改文案/批准状态，不发布。`};
    },
    reorderWork:async(workId,rawParams)=>{
      if(!rawParams||typeof rawParams!=="object")return null;
      const input=rawParams as Record<string,unknown>;
      const edition=input.edition==="x"?"x":"xhs";const cardId=String(input.cardId);const delta=Number(input.delta);const expected=Number(input.expectedRevision);
      if(!Number.isInteger(delta))return null;
      const accountId=await currentCreatorAccountId(dataDir);
      return await withBilingualDocLock(dataDir,accountId,workId,async()=>{
        const doc=await loadBilingualDocument(dataDir,workId,accountId);
        if(!doc)return null;
        const source=edition==="x"?doc.x:doc.xhs;
        if(source.revision!==expected||(edition==="x"&&!doc.x.includeCards))return null;
        let updated;
        try{updated=reorderEditionCard(doc,edition,cardId,delta)}catch{return null}
        await saveBilingualDocument(dataDir,updated,accountId);
        const next=edition==="x"?updated.x:updated.xhs;
        return {id:updated.id,draftId:updated.xhs.title||updated.goal,platform:edition==="x"?"X":"小红书图文",status:`r${next.revision}`,revision:next.revision};
      });
    },
    prepareWorkApprove:async(input)=>{
      const workId=String(input.workId);const edition=input.edition==="x"?"x":"xhs";const revision=Number(input.revision);
      const accountId=await currentCreatorAccountId(dataDir);const doc=await loadBilingualDocument(dataDir,workId,accountId);
      if(!doc)return null;const source=edition==="x"?doc.x:doc.xhs;
      if(source.revision!==revision||source.approval==="approved")return null;
      const label=edition==="xhs"?"小红书图文":"X";
      return {id:doc.id,draftId:doc.xhs.title||doc.goal,platform:label,status:source.approval,revision:source.revision,
        detail:`作品版本 ${label} r${source.revision} · 批准当前版本供作者后续流程使用；只标记批准，不修改标题/正文/卡片，不发布到任何平台。`};
    },
    approveWork:async(workId,rawParams)=>{
      if(!rawParams||typeof rawParams!=="object")return null;
      const params=rawParams as Record<string,unknown>;const edition=params.edition==="x"?"x":"xhs";const revision=Number(params.revision);const expected=Number(params.expectedRevision);
      if(!Number.isInteger(revision)||revision!==expected)return null;
      const accountId=await currentCreatorAccountId(dataDir);
      return await withBilingualDocLock(dataDir,accountId,workId,async()=>{
        const doc=await loadBilingualDocument(dataDir,workId,accountId);if(!doc)return null;
        const source=edition==="x"?doc.x:doc.xhs;if(source.revision!==expected||source.approval==="approved")return null;
        let updated;try{updated=approveEdition(doc,edition,revision)}catch{return null}
        if(updated===doc)return null;await saveBilingualDocument(dataDir,updated,accountId);
        const next=edition==="x"?updated.x:updated.xhs;
        return {id:updated.id,draftId:updated.xhs.title||updated.goal,platform:edition==="x"?"X":"小红书图文",status:next.approval,revision:next.revision};
      });
    },
    prepareWorkEdit:async(input)=>{
      const workId=String(input.workId);const accountId=await currentCreatorAccountId(dataDir); const doc=await loadBilingualDocument(dataDir,workId,accountId);if(!doc||doc.xhs.revision!==Number(input.revision))return null;
      if(input.field==="delegateDraft"){
        const source=(await delegates.list()).find(row=>row.id===input.delegateId);const summary=source?.candidateSummary?.trim()??"";
        if(source?.status!=="completed"||!summary||summary.length>300||summary.replace(/\s/g,"").length>180||summary.split("").some(ch=>ch.charCodeAt(0)<32)||summary===doc.xhs.body)return null;
        return {id:doc.id,draftId:doc.xhs.title||doc.goal,platform:"小红书图文",status:doc.xhs.approval,revision:doc.xhs.revision,digestText:summary,
          detail:`版本 小红书图文 r${doc.xhs.revision} → r${doc.xhs.revision+1} · 将后台委托「${source.draftId}」已完成候选全文写入正文：「${summary}」；不截断，其他字段不变，批准重置为未批准，不发布。`};
      }
      const field=input.field==="deckTitle"?"deckTitle":input.field==="tags"?"tags":input.field==="caption"?"caption":input.field==="cardTitle"?"cardTitle":"body";
      if(field==="cardTitle"){const title=String(input.title);let preview;try{preview=editBilingualEdition(doc,"xhs",{cardId:String(input.cardId),title,source:"manual"})}catch{return null}if(preview===doc)return null;return {id:doc.id,draftId:doc.xhs.title||doc.goal,platform:"小红书图文",status:doc.xhs.approval,revision:doc.xhs.revision,detail:`版本 小红书图文 r${doc.xhs.revision} → r${doc.xhs.revision+1} · 将卡片 ${String(input.cardId)} 标题改为：「${title}」；仅经本次人工确认修改目标卡片标题，其他字段不变，批准重置为未批准，不发布。`};}
      if(field==="caption"){const caption=String(input.caption);let preview;try{preview=editBilingualEdition(doc,"xhs",{cardId:String(input.cardId),caption,source:"manual"})}catch{return null}if(preview===doc)return null;return {id:doc.id,draftId:doc.xhs.title||doc.goal,platform:"小红书图文",status:doc.xhs.approval,revision:doc.xhs.revision,detail:`版本 小红书图文 r${doc.xhs.revision} → r${doc.xhs.revision+1} · 将卡片 ${String(input.cardId)} 文案改为：「${caption}」；其他卡片及标题/正文/标签不变，批准重置为未批准，不发布。`};}
      const value=String(field==="deckTitle"?input.title:field==="tags"?(input.tags as unknown[]).join("、"):input.text);
      if(field==="tags"){if(JSON.stringify(doc.xhs.tags)===JSON.stringify(input.tags))return null}else if((field==="deckTitle"?doc.xhs.title:doc.xhs.body)===(field==="deckTitle"?input.title:input.text))return null;
      return {id:doc.id,draftId:doc.xhs.title||doc.goal,platform:"小红书图文",status:doc.xhs.approval,revision:doc.xhs.revision,
        detail:`版本 小红书图文 r${doc.xhs.revision} → r${doc.xhs.revision+1} · 将${field==="deckTitle"?"标题":field==="tags"?"话题标签":"正文"}改为：「${value}」；其他字段不变，批准重置为未批准，不发布。`};
    },
    editWork:async(workId,rawParams)=>{
      if(!rawParams||typeof rawParams!=="object")return null;
      const params=rawParams as Record<string,unknown>;
      const field=params.field==="deckTitle"?"deckTitle":params.field==="tags"?"tags":params.field==="delegateDraft"?"delegateDraft":params.field==="caption"?"caption":params.field==="cardTitle"?"cardTitle":"body";
      const value=field==="tags"?params.tags:(field==="deckTitle"||field==="cardTitle")?params.title:field==="delegateDraft"?params.sourceSummary:field==="caption"?params.caption:params.text;
      if(params.edition!=="xhs"||(field==="tags"?!Array.isArray(value)||value.some((tag)=>typeof tag!=="string"):typeof value!=="string")||((field==="caption"||field==="cardTitle")&&typeof params.cardId!=="string"))return null; if(field==="delegateDraft"){const source=(await delegates.list()).find(row=>row.id===params.delegateId);if(source?.status!=="completed"||source.candidateSummary!==value)return null;}
      const expected=Number(params.expectedRevision);const revision=Number(params.revision);if(revision!==expected)return null; const accountId=await currentCreatorAccountId(dataDir); return await withBilingualDocLock(dataDir,accountId,workId,async()=>{
        const doc=await loadBilingualDocument(dataDir,workId,accountId);if(!doc||doc.xhs.revision!==expected)return null;
        let updated;try{updated=editBilingualEdition(doc,"xhs",field==="deckTitle"?{deckTitle:value as string}:field==="tags"?{tags:value as string[]}:field==="caption"?{cardId:params.cardId as string,caption:value as string,source:"manual"}:field==="cardTitle"?{cardId:params.cardId as string,title:value as string,source:"manual"}:{body:value as string})}catch{return null}
        if(updated===doc)return null;await saveBilingualDocument(dataDir,updated,accountId);
        return {id:updated.id,draftId:updated.xhs.title||updated.goal,platform:"小红书图文",status:"edited",revision:updated.xhs.revision};
      });
    },
  }):null;
  const dshChat=dshPaths&&activeLlm?await createConfiguredDshChat({
    dataDir, storage:deps.storage,
    provider:activeLlm,
    secret:getProviderSecret(deps.vault,activeLlm.id),
    paths:dshPaths,
    onSnapshot:(snapshot)=>{if(!win.isDestroyed())win.webContents.send("dsh-chat:snapshot",snapshot)},
    generateStory:createDshStoryTool({dataDir,paths:dshPaths,provider:activeLlm,secret:getProviderSecret(deps.vault,activeLlm.id),storage:deps.storage}),
    resolveArtifact:(id)=>readChatArtifact(dataDir,id),
    renderIllustration:(input)=>renderIllustrationToArtifact(dataDir,input),
    listDelegates:async(limit)=>(await delegates.list()).slice(0,limit).map(delegate=>({
      ...delegateView(delegate),updatedAt:delegate.updatedAt,
      ...(delegate.candidateTitle?{candidateTitle:delegate.candidateTitle}:{}),
      ...(delegate.candidateSummary?{candidateSummary:delegate.candidateSummary}:{}),
    })),
    ...(dshAction?{proposeDelegatePause:(input)=>dshAction.proposeDelegatePause(input)}:{}),
    ...(dshAction?{
      proposeDelegateResume:(input)=>dshAction.proposeDelegateResume(input),
      proposeDelegateRevoke:(input)=>dshAction.proposeDelegateRevoke(input),
      proposeDelegateCreate:(input)=>dshAction.proposeDelegateCreate(input),
      listSchedule:async(limit)=>(await deps.schedule.list(await currentCreatorAccountId(dataDir))).slice(0,limit).map(item=>({
        id:item.id,draftId:item.draftId,platform:item.platform,plannedAt:item.plannedAt,status:item.status,
      })),
      proposeTaskCancel:(input)=>dshAction.proposeTaskCancel(input),
      listWorkCards:async(input)=>{
        if(!isRecord(input)||typeof input.workId!=="string"||!/^[A-Za-z0-9._:-]{1,128}$/.test(input.workId))return {status:"invalid_request"};
        const accountId=await currentCreatorAccountId(dataDir);
        const doc=await loadBilingualDocument(dataDir,input.workId,accountId);
        if(!doc)return {status:"not_found"};
        const cards=(rows:typeof doc.xhs.cards)=>rows.map((card,index)=>({id:card.id,position:index+1,title:card.title,caption:card.caption,locked:card.locked===true}));
        return {status:"ok",workId:doc.id,title:doc.xhs.title||doc.goal,
          xhs:{revision:doc.xhs.revision,approval:doc.xhs.approval,title:doc.xhs.title,body:doc.xhs.body,tags:doc.xhs.tags,cards:cards(doc.xhs.cards)},
          x:{revision:doc.x.revision,approval:doc.x.approval,included:doc.x.includeCards===true,cards:cards(doc.x.cards)}};
      },
      proposeWorkReorder:(input)=>dshAction.proposeWorkReorder(input),
      proposeWorkApprove:(input)=>dshAction.proposeWorkApprove(input),
      proposeWorkEdit:(input)=>dshAction.proposeWorkEdit(input),
    }:{}),
  }):null;
  if(dshChat&&dshAction)dshAction.setListener((confirmation)=>dshChat.setConfirmation(confirmation)); const workbench=createDesktopDshWorkbench(win,{session:electronSession,WebContentsView},{isPackaged:app.isPackaged,resourcesPath:process.resourcesPath,cwd:process.cwd()});
  let tray:Tray|null=null;
  const lifecycle=new DesktopLifecycle({
    e2e:test,
    window:win,
    saveBounds:()=>{if(!test)saveWindowBounds(dataDir,win.getBounds())},
    teardown:{
      stopScheduler:()=>{hostGrants.revokeAll();dshAction?.revokeAll();scheduler.stop()},
      stopDelegates:()=>delegates.stopAll(),
      closeServices:async()=>{
        let runtimeError:unknown;
        try{await dshChat?.shutdown()}catch(error){runtimeError=error}
        try{await workbench.dispose()}catch(error){runtimeError??=error}; try{await deps.mcp.close()}finally{deps.storage.close()}
        if(runtimeError)throw runtimeError;
      },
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
    ...workHandlers(deps,focusToken),...creatorHandlers(deps),...creatorAccountHandlers(deps,()=>{hostGrants.revokeAll();dshAction?.revokeAll()}),...libraryHandlers(deps),...createLlmHandlers(deps),...createMcpHandlers(deps),...dshChatHandlers(dshChat,dshAction??undefined),...createStructuredCandidateHandlers({dataDir,storage:deps.storage,ledger:hostGrants}),...createDshWorkbenchHandlers(workbench,{viewport:()=>{const {width,height}=win.getContentBounds();return {width,height}}}),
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
            return ok(await delegates.listObserved());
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
            return ok(await delegates.listObserved());
          }
          case "delegate-pause":
          case "delegate-resume":
          case "delegate-revoke":{
            if(typeof input.id!=="string")return fail("INVALID_PAYLOAD");
            const updated=input.op==="delegate-pause"?await delegates.pause(input.id)
              :input.op==="delegate-resume"?await delegates.resume(input.id):await delegates.revoke(input.id);
            if(!updated)return fail("INVALID_PAYLOAD","未找到该后台委托。");
            return ok(await delegates.listObserved());
          }
          case "delegate-alerts":{
            if(typeof input.id!=="string"||typeof input.candidateAlerts!=="boolean")return fail("INVALID_PAYLOAD");
            const updated=await delegates.setCandidateAlerts(input.id,input.candidateAlerts);
            if(!updated)return fail("INVALID_PAYLOAD","未找到该后台委托。");
            return ok(await delegates.listObserved());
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
