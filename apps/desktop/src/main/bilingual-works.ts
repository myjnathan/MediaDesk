import type { IpcResult } from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { fail, isRecord } from "./ipc-result.ts";
import { composerWorks } from "./bilingual-composer.ts";
import { deliveryWorks } from "./bilingual-delivery.ts";
import { videoWorks } from "./bilingual-video.ts";

export function bilingualWorks(deps: DesktopIpcDependencies) {
  const composer = composerWorks(deps);
  const delivery = deliveryWorks(deps);
  const video = videoWorks(deps);
  return async (payload: unknown): Promise<IpcResult<unknown>> => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const op = String(payload.op);
    if (op === "bilingual-deliver") return await delivery(payload);
    if (op === "bilingual-video-render" || op === "bilingual-video-read") return await video(payload);
    return await composer(payload);
  };
}
