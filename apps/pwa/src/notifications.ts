export interface QuietHours {
  enabled: boolean;
  quietStart: string;
  quietEnd: string;
}

export function parseClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(typeof value === "string" ? value.trim() : "");
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function isQuietTime(date: Date, quiet: QuietHours): boolean {
  if (!quiet.enabled) return false;
  const start = parseClock(quiet.quietStart);
  const end = parseClock(quiet.quietEnd);
  if (start === null || end === null) {
    // An enabled but malformed window fails safe: stay silent rather than ping.
    return true;
  }
  const now = date.getHours() * 60 + date.getMinutes();
  if (start === end) return true;
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

export type NotificationOutcome =
  | "sent"
  | "suppressed_quiet"
  | "unsupported"
  | "denied"
  | "permission_required";

function notificationApi(): typeof Notification | null {
  const candidate = (globalThis as { Notification?: typeof Notification }).Notification;
  return candidate ?? null;
}

export async function requestNotificationPermission(): Promise<boolean> {
  const api = notificationApi();
  if (!api) return false;
  if (api.permission === "granted") return true;
  if (api.permission === "denied") return false;
  try {
    return (await api.requestPermission()) === "granted";
  } catch {
    return false;
  }
}

export async function notifyBriefing(
  summary: string,
  quiet: QuietHours,
  now: Date = new Date(),
): Promise<NotificationOutcome> {
  if (isQuietTime(now, quiet)) return "suppressed_quiet";
  const api = notificationApi();
  if (!api) return "unsupported";
  if (api.permission === "denied") return "denied";
  if (api.permission !== "granted") return "permission_required";
  new api("MediaDesk 今日简报", {
    body: summary.slice(0, 140),
    tag: "mediadesk-briefing",
  });
  return "sent";
}
