import { create } from "zustand";
import type { CreatorAccountState } from "../../shared/creator-account.ts";
import { call } from "../ipc.ts";

interface CreatorAccountStoreState {
  account: CreatorAccountState | null;
  loading: boolean;
  error: string | null;
  load(): Promise<void>;
  select(id: string | null): Promise<boolean>;
  create(name: string): Promise<boolean>;
}

function failureText(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  return "无法读取创作账号，请检查本地存储。";
}

export const useCreatorAccountStore = create<CreatorAccountStoreState>((set) => {
  async function run(payload: Record<string, unknown>): Promise<boolean> {
    set({ loading: true, error: null });
    try {
      const account = await call<CreatorAccountState>("creator:accounts", payload);
      set({ account, loading: false, error: null });
      return true;
    } catch (error) {
      set({ loading: false, error: failureText(error) });
      return false;
    }
  }
  return {
    account: null,
    loading: false,
    error: null,
    async load() {
      await run({ op: "state" });
    },
    select(id) {
      return run({ op: "select", id });
    },
    create(name) {
      return run({ op: "create", name });
    },
  };
});
