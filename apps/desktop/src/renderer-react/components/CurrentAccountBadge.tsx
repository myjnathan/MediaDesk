import { useEffect } from "react";
import { UserRound } from "lucide-react";
import { useShellStore } from "../app-state.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";

export function CurrentAccountBadge() {
  const account = useCreatorAccountStore((state) => state.account);
  const loading = useCreatorAccountStore((state) => state.loading);
  const error = useCreatorAccountStore((state) => state.error);
  const load = useCreatorAccountStore((state) => state.load);

  useEffect(() => {
    void load();
  }, [load]);

  const name = account?.currentName ?? "默认账号";
  return (
    <div className="story-account-badge">
      <span>当前账号</span>
      <button
        type="button"
        id="story-current-account"
        data-current-account={name}
        aria-label={"当前账号：" + name + "，点击切换"}
        onClick={() => useShellStore.getState().openAccountsSection("creator")}
      >
        <UserRound aria-hidden="true" size={13} strokeWidth={1.8} />
        {loading && !account ? "读取账号…" : name}
      </button>
      {error ? <small role="alert">{error}</small> : null}
    </div>
  );
}
