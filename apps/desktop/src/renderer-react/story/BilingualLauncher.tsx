import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import { call, errorText } from "../ipc.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import type { BilingualSummary } from "../../shared/bilingual.ts";
import { useBilingualStore } from "./bilingual-store.ts";

export function BilingualLauncher() {
  const [items, setItems] = useState<BilingualSummary[]>([]);
  const [error, setError] = useState("");
  const doc = useBilingualStore((state) => state.doc);
  const open = useBilingualStore((state) => state.open);
  const accountKey = useCreatorAccountStore((state) => state.account?.currentId ?? "default");

  useEffect(() => {
    let live = true;
    setItems([]);
    const refresh = () => {
      void call<BilingualSummary[]>("studio:works", { op: "bilingual-list" })
        .then(rows => { if (live) { setItems(rows); setError(""); } })
        .catch(e => { if (live) setError(errorText(e)); });
    };
    refresh();
    window.addEventListener("bilingual-changed", refresh);
    return () => {
      live = false;
      window.removeEventListener("bilingual-changed", refresh);
    };
  }, [accountKey]);

  if (doc || !items.length) return error ? <small role="alert">{error}</small> : null;
  return (
    <div className="bl-launcher">
      <small>已保存的双语作品</small>
      {items.map(item => (
        <button key={item.id} type="button" onClick={() => void open(item.id)}>
          <FolderOpen aria-hidden="true" size={14} />
          {item.xhs.title || item.goal} · 小红书 v{item.xhs.revision} / X v{item.x.revision}
        </button>
      ))}
    </div>
  );
}
