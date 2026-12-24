import type {createDesktopServices} from "./desktop-services.ts";
import type {StoryCheckpointStore} from "./story-checkpoint.ts";
import type {IpcChannel,IpcResult} from "../shared/ipc-contract.ts";
import type {LlmClient} from "../core/briefing-engine.ts";
import type {probeLlmConnection} from "../core/llm-connection.ts";
import type {OfficialStoryRuntimeConfig} from "./official-story-checkpoint.ts";
export type DesktopIpcDependencies=Awaited<ReturnType<typeof createDesktopServices>>&{
  llmClient?:LlmClient;probeLlm?:typeof probeLlmConnection;checkpoints?:StoryCheckpointStore;
  officialStory?:OfficialStoryRuntimeConfig;
  openExternal?:(url:string)=>Promise<void>;revealPath?:(target:string)=>void;
  pickLibraryFolder?:()=>Promise<string|null>;
};
export type IpcHandlers=Record<IpcChannel,(input?:unknown)=>Promise<IpcResult<unknown>>>;
