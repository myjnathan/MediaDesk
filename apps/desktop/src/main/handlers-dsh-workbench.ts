import type { WorkbenchPresentation } from "../shared/dsh-workbench.ts";
import type { IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";

export interface DshWorkbenchControlPort {
  presentation(): WorkbenchPresentation;
  start(): Promise<WorkbenchPresentation>;
  retry(): Promise<WorkbenchPresentation>;
  setBounds(region: { x: number; y: number; width: number; height: number }, viewport: { width: number; height: number }): boolean;
  setVisible(visible: boolean): void;
  dispose(): Promise<WorkbenchPresentation>;
}
export interface DshWorkbenchHandlerOptions {
  /** Trusted host-viewport source; renderer payload never supplies these dimensions. */
  readonly viewport: () => { readonly width: number; readonly height: number };
  readonly publish?: (presentation: WorkbenchPresentation) => void;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key)) && allowed.every(key => key in value);
}
function regionOf(value: unknown): { x: number; y: number; width: number; height: number } | null {
  if (!isRecord(value) || !exactKeys(value, ["x", "y", "width", "height"])) return null;
  if (![value.x, value.y, value.width, value.height].every(part => typeof part === "number" && Number.isFinite(part))) return null;
  return { x: value.x as number, y: value.y as number, width: value.width as number, height: value.height as number };
}

/** Fixed control surface only; credentials, origins, URLs and Electron objects never cross IPC. */
export function createDshWorkbenchHandlers(service: DshWorkbenchControlPort | null, options: DshWorkbenchHandlerOptions): Partial<IpcHandlers> {
  const publish = (presentation: WorkbenchPresentation) => {
    try { options.publish?.(presentation); } catch { /* a closed renderer cannot break cleanup or process ownership */ }
  };
  return {
    "dsh:workbench": async (payload) => {
      if (!isRecord(payload) || typeof payload.op !== "string") return fail("INVALID_PAYLOAD");
      if (payload.op === "state") {
        if (!exactKeys(payload, ["op"])) return fail("INVALID_PAYLOAD");
        if (!service) return fail("DSH_UNAVAILABLE", "官方工作台尚未配置。");
        return ok(service.presentation());
      }
      if (!service) return fail("DSH_UNAVAILABLE", "官方工作台尚未配置。");
      if ((payload.op === "start" || payload.op === "retry" || payload.op === "dispose") && !exactKeys(payload, ["op"])) return fail("INVALID_PAYLOAD");
      try {
        if (payload.op === "start" || payload.op === "retry") {
          const presentation = payload.op === "start" ? await service.start() : await service.retry();
          publish(presentation);
          return ok(presentation);
        }
        if (payload.op === "layout") {
          if (!exactKeys(payload, ["op", "bounds"])) return fail("INVALID_PAYLOAD");
          const region = regionOf(payload.bounds);
          if (!region) return fail("INVALID_PAYLOAD", "工作台边界必须是有限数字。");
          const viewport = options.viewport();
          const accepted = service.setBounds(region, viewport);
          const presentation = service.presentation();
          publish(presentation);
          return ok({ presentation, accepted });
        }
        if (payload.op === "visible") {
          if (!exactKeys(payload, ["op", "visible"]) || typeof payload.visible !== "boolean") return fail("INVALID_PAYLOAD");
          service.setVisible(payload.visible);
          const presentation = service.presentation();
          publish(presentation);
          return ok(presentation);
        }
        if (payload.op === "dispose") {
          const presentation = await service.dispose();
          publish(presentation);
          return ok(presentation);
        }
        return fail("INVALID_PAYLOAD");
      } catch {
        return fail("INTERNAL_ERROR", "工作台操作未完成，请检查状态后显式重试。");
      }
    },
  };
}
