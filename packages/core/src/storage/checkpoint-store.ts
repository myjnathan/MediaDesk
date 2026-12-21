export const CHECKPOINT_STORAGE_KEY = "runtime/story-checkpoints.json";

export interface SyncCheckpointStorage {
  writeJson(key: string, value: unknown): Promise<void>;
  readJsonSync<T = unknown>(key: string): T | null;
  writeJsonSync(key: string, value: unknown): void;
}

export function isSyncCheckpointStorage(storage: unknown): storage is SyncCheckpointStorage {
  if (!storage || typeof storage !== "object") return false;
  const candidate = storage as Record<string, unknown>;
  return (
    typeof candidate.writeJson === "function" &&
    typeof candidate.readJsonSync === "function" &&
    typeof candidate.writeJsonSync === "function"
  );
}

export function loadSyncJson(storage: SyncCheckpointStorage, key: string): unknown {
  try {
    return storage.readJsonSync(key);
  } catch (error) {
    console.warn("Checkpoint snapshot unreadable; starting empty:", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

export function saveSyncJson(storage: SyncCheckpointStorage, key: string, value: unknown): boolean {
  try {
    storage.writeJsonSync(key, value);
    return true;
  } catch (error) {
    console.warn("Checkpoint snapshot could not be persisted:", error instanceof Error ? error.name : "unknown");
    return false;
  }
}
