import {contextBridge,ipcRenderer} from "electron";
import {isIpcChannel} from "../shared/ipc-contract.ts";
import {isBridgeEventChannel} from "../shared/bridge-events.ts";
contextBridge.exposeInMainWorld("creatorhub",{
  invoke:(channel:string,payload?:unknown)=>isIpcChannel(channel)
    ? ipcRenderer.invoke(channel,payload)
    : Promise.resolve({ok:false,error:{code:"UNKNOWN_CHANNEL",message:"未知操作"}}),
  on:(channel:string,listener:(payload:unknown)=>void)=>{
    if(!isBridgeEventChannel(channel))return ()=>{};
    const subscription=(_event:unknown,payload:unknown)=>listener(payload);
    ipcRenderer.on(channel,subscription);
    return ()=>ipcRenderer.removeListener(channel,subscription);
  },
});
ipcRenderer.on("workspace-interrupted",()=>window.dispatchEvent(new Event("workspace-interrupted")));
