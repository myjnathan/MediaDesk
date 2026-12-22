import type { BilingualDocument } from "../../shared/bilingual.ts";
import type { CreatorAccountState } from "../../shared/creator-account.ts";
import { call, errorText } from "../ipc.ts";
import { useAppStore } from "./app-store.ts";

export async function loadWorkForDelivery(id: string): Promise<boolean> {
  const state = useAppStore.getState();
  if (state.busy) return false;
  const epoch = state.accountEpoch;
  useAppStore.setState({ busy: true, statusText: "正在读取双语作品…", error: "" });
  try {
    const doc = await call<BilingualDocument>("studio:works", { op: "bilingual-load", id });
    if (useAppStore.getState().accountEpoch !== epoch) return false;
    useAppStore.setState({ doc, busy: false, statusText: "", error: "" });
    useAppStore.getState().pushDrawer("delivery");
    return true;
  } catch (error) {
    if (useAppStore.getState().accountEpoch !== epoch) return false;
    const message = errorText(error);
    useAppStore.setState({ busy: false, statusText: "", error: message });
    useAppStore.getState().showToast(message);
    return false;
  }
}

export async function switchCreatorAccount(
  payload: { op: "select"; id: string | null } | { op: "create"; name: string },
): Promise<CreatorAccountState> {
  const account = await call<CreatorAccountState>("creator:accounts", payload);
  useAppStore.getState().resetForIdentity(account);
  await useAppStore.getState().refreshBilingualList();
  useAppStore.getState().showToast(`已切换创作身份：${account.currentName}`);
  return account;
}
