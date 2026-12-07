import type { RemoteBriefing, RemoteDraft } from "../../../packages/core/src/contracts/remote-api.ts";

const PWA_DB_NAME = "mediadesk-pwa";
const DB_VERSION = 1;
type StoreName = "auth" | "cache" | "settings";

export interface PwaSession {
  baseUrl: string;
  token: string;
  deviceId: string;
  deviceName: string;
  expiresAt: string;
}

export interface PwaCache {
  briefing: RemoteBriefing | null;
  drafts: RemoteDraft[];
}

export interface NotifySettings {
  enabled: boolean;
  quietStart: string;
  quietEnd: string;
}

export const DEFAULT_NOTIFY_SETTINGS: NotifySettings = {
  enabled: true,
  quietStart: "22:00",
  quietEnd: "08:00",
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexeddb_unavailable"));
      return;
    }
    const request = indexedDB.open(PWA_DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      for (const name of ["auth", "cache", "settings"] as StoreName[]) {
        if (!database.objectStoreNames.contains(name)) database.createObjectStore(name);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb_open_failed"));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb_request_failed"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("indexeddb_failed"));
    transaction.onabort = () => reject(transaction.error ?? new Error("indexeddb_aborted"));
  });
}

async function readValue<T>(store: StoreName, key: string): Promise<T | null> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(store, "readonly");
    const stored = await requestResult(transaction.objectStore(store).get(key));
    return (stored as T | undefined) ?? null;
  } finally {
    database.close();
  }
}

async function writeValue(store: StoreName, key: string, value: unknown): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(store, "readwrite");
    transaction.objectStore(store).put(value, key);
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

async function deleteValue(store: StoreName, key: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(store, "readwrite");
    transaction.objectStore(store).delete(key);
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

export function loadSession(): Promise<PwaSession | null> {
  return readValue<PwaSession>("auth", "session");
}

export function saveSession(session: PwaSession): Promise<void> {
  return writeValue("auth", "session", session);
}

export function clearSession(): Promise<void> {
  return deleteValue("auth", "session");
}

export function loadCache(): Promise<PwaCache | null> {
  return readValue<PwaCache>("cache", "latest");
}

export function saveCache(cache: PwaCache): Promise<void> {
  return writeValue("cache", "latest", cache);
}

export function loadNotifySettings(): Promise<NotifySettings | null> {
  return readValue<NotifySettings>("settings", "notifications");
}

export function saveNotifySettings(settings: NotifySettings): Promise<void> {
  return writeValue("settings", "notifications", settings);
}
