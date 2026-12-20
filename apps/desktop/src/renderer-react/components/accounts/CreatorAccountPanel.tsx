import { useEffect, useState } from "react";
import { Plus, UserRound } from "lucide-react";
import { CREATOR_ACCOUNT_NAME_MAX } from "../../../shared/creator-account.ts";
import { useCreatorAccountStore } from "../../stores/creator-account-store.ts";

export function CreatorAccountPanel() {
  const account = useCreatorAccountStore((state) => state.account);
  const loading = useCreatorAccountStore((state) => state.loading);
  const error = useCreatorAccountStore((state) => state.error);
  const select = useCreatorAccountStore((state) => state.select);
  const create = useCreatorAccountStore((state) => state.create);
  const [name, setName] = useState("");

  useEffect(() => {
    void useCreatorAccountStore.getState().load();
  }, []);

  async function add() {
    const trimmed = name.trim();
    if (!trimmed || loading) return;
    if (await create(trimmed)) setName("");
  }

  const current = account?.currentName ?? "默认账号";
  const accounts = account?.accounts ?? [{ id: null, name: "默认账号", builtin: true }];
  return (
    <section id="creator-account-panel" className="md-account-panel">
      <div className="md-account-head">
        <div>
          <h2>创作账号</h2>
          <p>
            每个创作账号的偏好与记忆独立保存，切换后新任务只加载当前账号的偏好，互不串用。
            默认账号沿用升级前的旧记忆。
          </p>
        </div>
        <strong id="creator-account-current" data-account-current={current}>
          <UserRound aria-hidden="true" size={15} strokeWidth={1.8} />
          当前创作账号：{current}
        </strong>
      </div>
      {error ? <p className="md-account-error" role="alert">{error}</p> : null}
      <ul id="creator-account-list" className="md-account-list">
        {accounts.map((row) => {
          const selected = row.id === (account?.currentId ?? null);
          return (
            <li key={row.id ?? "default"}>
              <button
                type="button"
                data-account-id={row.id ?? "default"}
                aria-pressed={selected}
                disabled={loading}
                onClick={() => void select(row.id)}
              >
                <span>{row.name}</span>
                <small>{row.builtin ? "沿用升级前的旧记忆" : row.id}</small>
                {selected ? <em>当前</em> : null}
              </button>
            </li>
          );
        })}
      </ul>
      <form
        className="md-account-create"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <input
          aria-label="新账号名称"
          placeholder="例如：摄影号"
          maxLength={CREATOR_ACCOUNT_NAME_MAX}
          value={name}
          disabled={loading}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="md-account-add" disabled={loading || !name.trim()}>
          <Plus aria-hidden="true" size={14} strokeWidth={2} />
          新建并切换
        </button>
      </form>
      <p className="md-account-hint">记忆管理在「扩展 → 记忆」：可查看、更正或遗忘当前账号的偏好。</p>
    </section>
  );
}
