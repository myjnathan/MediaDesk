import {contextBridge,ipcRenderer} from "electron";
import {isIpcChannel} from "../shared/ipc-contract.ts";
contextBridge.exposeInMainWorld("creatorhub",{
  invoke:(channel:string,payload?:unknown)=>isIpcChannel(channel)
    ? ipcRenderer.invoke(channel,payload)
    : Promise.resolve({ok:false,error:{code:"UNKNOWN_CHANNEL",message:"未知操作"}}),
});
ipcRenderer.on("workspace-interrupted",()=>window.dispatchEvent(new Event("workspace-interrupted")));
