import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import {
  ScheduleQueueStore,
  ScheduleScheduler,
  ScheduleStore,
  type ScheduleNotification,
} from "../../../../packages/core/src/schedule/index.ts";

export interface ScheduleServices {
  store: ScheduleStore;
  queue: ScheduleQueueStore;
  scheduler: ScheduleScheduler;
  dispose: () => void;
}

export function createScheduleServices(options: {
  storage: StorageDriver;
  notify: (notification: ScheduleNotification) => void | Promise<void>;
  now?: () => Date;
  intervalMs?: number;
  onError?: (error: unknown) => void;
}): ScheduleServices {
  const store = new ScheduleStore(options.storage, { now: options.now });
  const queue = new ScheduleQueueStore({
    storage: options.storage,
    scheduleStore: store,
    now: options.now,
  });
  const scheduler = new ScheduleScheduler({
    store,
    notify: options.notify,
    now: options.now,
    intervalMs: options.intervalMs,
    onError: options.onError,
  });
  return {
    store,
    queue,
    scheduler,
    dispose: () => scheduler.stop(),
  };
}

export function createElectronNotifier(
  electron: {
    Notification?: {
      isSupported?: () => boolean;
      new (options: { title: string; body: string }): { show: () => void };
    };
  },
  onCompanionNotify?: (notification: ScheduleNotification) => void | Promise<void>,
): (notification: ScheduleNotification) => Promise<void> {
  return async (notification) => {
    if (onCompanionNotify) await onCompanionNotify(notification);
    const Notification = electron.Notification;
    if (!Notification) return;
    if (typeof Notification.isSupported === "function" && !Notification.isSupported()) return;
    new Notification({ title: notification.title, body: notification.body }).show();
  };
}

interface PowerMonitorLike {
  on(event: string, listener: () => void | Promise<void>): void;
}

export function bindScheduleWakeCatchUp(
  powerMonitor: PowerMonitorLike | undefined,
  scheduler: Pick<ScheduleScheduler, "tick">,
  onError: (error: unknown) => void = (error) =>
    console.warn("Schedule wake catch-up failed.", error),
): (() => Promise<void>) | null {
  if (!powerMonitor || typeof powerMonitor.on !== "function") return null;
  const wake = async (): Promise<void> => {
    try {
      await scheduler.tick();
    } catch (error) {
      onError(error);
    }
  };
  powerMonitor.on("resume", wake);
  return wake;
}

interface ScheduleBadgeHost {
  app?: {
    setBadgeCount?: (count: number) => unknown;
    dock?: { setBadge?: (text: string) => unknown };
  };
}

export function applyScheduleBadge(host: ScheduleBadgeHost, count: number): void {
  const app = host.app;
  if (!app) return;
  const badgeCount = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  if (typeof app.setBadgeCount === "function") {
    app.setBadgeCount(badgeCount);
    return;
  }
  app.dock?.setBadge?.(badgeCount > 0 ? String(badgeCount) : "");
}
