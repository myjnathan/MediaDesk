export interface IpcSenderFrameLike {
  url?: string;
  origin?: string;
}

export interface IpcEventLike {
  senderFrame?: IpcSenderFrameLike | null;
}

export interface WebContentsSecurityTarget {
  mainFrame?: unknown;
  on?: (
    event: string,
    listener: (event: { preventDefault?: () => void }, url?: string) => void,
  ) => void;
  setWindowOpenHandler?: (handler: (details: { url: string }) => { action: "deny" }) => void;
}

export function validateIpcSender(
  event: unknown,
  expectedMainFrame: unknown,
  allowedUrlPrefix = "file://",
): boolean {
  if (typeof event === "object" && event !== null && "senderFrame" in event) {
    const frame = (event as IpcEventLike).senderFrame;
    if (frame === null || frame === undefined) return false;
    if (
      expectedMainFrame !== undefined &&
      expectedMainFrame !== null &&
      frame !== expectedMainFrame
    ) {
      return false;
    }
    if (
      typeof frame.url === "string" &&
      frame.url.length > 0 &&
      !frame.url.startsWith(allowedUrlPrefix)
    ) {
      return false;
    }
    return true;
  }
  if (expectedMainFrame !== undefined && expectedMainFrame !== null) return false;
  return true;
}

export function attachWebContentsSecurityGuards(
  contents: WebContentsSecurityTarget | undefined,
  allowedUrlPrefix = "file://",
): void {
  if (contents?.setWindowOpenHandler) {
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
  }
  if (contents?.on) {
    contents.on("will-navigate", (event, url) => {
      if (typeof url === "string" && !url.startsWith(allowedUrlPrefix)) {
        event.preventDefault?.();
      }
    });
  }
}
