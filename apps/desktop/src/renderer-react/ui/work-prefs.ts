import { useCallback, useState } from "react";

const STORAGE_KEY = "mediadesk.work-favorites";

function readFavorites(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (value === true) result[key] = true;
    }
    return result;
  } catch (error) {
    console.warn("无法读取作品收藏偏好", error);
    return {};
  }
}

function writeFavorites(favorites: Record<string, boolean>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
  } catch (error) {
    console.warn("无法保存作品收藏偏好", error);
  }
}

export function useWorkFavorites() {
  const [favorites, setFavorites] = useState<Record<string, boolean>>(readFavorites);
  const toggle = useCallback((key: string) => {
    setFavorites((previous) => {
      const next = { ...previous };
      if (next[key]) delete next[key];
      else next[key] = true;
      writeFavorites(next);
      return next;
    });
  }, []);
  return { favorites, toggle };
}
