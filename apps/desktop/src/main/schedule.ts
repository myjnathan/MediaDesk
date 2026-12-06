import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import {
  ScheduleScheduler,
  ScheduleStore,
  type ScheduleNotification,
} from "../../../../packages/core/src/schedule/index.ts";

export interface ScheduleServices {
  store: ScheduleStore;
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
  const scheduler = new ScheduleScheduler({
    store,
    notify: options.notify,
    now: options.now,
    intervalMs: options.intervalMs,
    onError: options.onError,
  });
  return {
    store,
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
