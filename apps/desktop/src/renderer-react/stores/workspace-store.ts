import {create} from "zustand";
type State={statuses:Record<string,{text:string;tone:string}>;setStatus:(key:string,text:string,tone:string)=>void};
export const useWorkspaceStore=create<State>(set=>({statuses:{},setStatus:(key,text,tone)=>set(s=>({statuses:{...s.statuses,[key]:{text,tone}}}))}));
