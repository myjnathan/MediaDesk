import type {McpServerSummary} from "./ipc-contract.ts";

// The IDs below also cover profiles saved before presets were persisted.
export function documentKind(server:Pick<McpServerSummary,"id"|"preset">){
  if(server.preset!==undefined)return server.preset==="filesystem"?undefined:server.preset;
  if(["notion-stdio","notion-remote"].includes(server.id))return "notion";
  return server.id==="google-docs"?"google-docs":undefined;
}
