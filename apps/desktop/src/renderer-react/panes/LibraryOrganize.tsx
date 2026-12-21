import { useState } from "react";
import { ListTree } from "lucide-react";
import { errorText } from "../ipc.ts";
import { libraryCall, type LibraryFolder } from "./library-api.ts";

interface OrganizeResult {
  folder: LibraryFolder;
  readOnly: boolean;
  summary: string;
  total: number;
  groups: Array<{
    name: string;
    relPath: string;
    count: number;
    notes: number;
    kinds: string[];
  }>;
}

export function LibraryOrganize({ folder }: { folder: LibraryFolder }) {
  const [result, setResult] = useState<OrganizeResult | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    if (busy) return;
    if (open && result) {
      setOpen(false);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await libraryCall<OrganizeResult>({ op: "organize", folderId: folder.id });
      setResult(next);
      setOpen(true);
    } catch (err) {
      setError(errorText(err));
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="md-organize-trigger"
        disabled={busy}
        title="按主题梳理目录（只读，不移动、改名或修改原文件）"
        onClick={() => void run()}
      >
        <ListTree aria-hidden="true" size={14} strokeWidth={1.8} />
        {busy ? "正在整理…" : "整理摘要"}
      </button>
      {open && result ? (
        <div className="md-organize" role="status" aria-label={"整理摘要 " + folder.name}>
          <strong>按主题梳理目录 · {folder.name}（只读）</strong>
          <p>{result.summary}</p>
          {result.groups.length > 0 ? (
            <ul>
              {result.groups.map((group) => (
                <li key={group.relPath || "root"}>
                  <span>{group.name} · {group.count} 项</span>
                  <small>
                    {group.kinds.join(" / ") || "资料"}
                    {group.notes > 0 ? ` · ${group.notes} 条手写说明` : ""}
                  </small>
                </li>
              ))}
            </ul>
          ) : null}
          <button type="button" onClick={() => setOpen(false)}>收起摘要</button>
        </div>
      ) : null}
      {error ? <span className="md-source-error" role="alert">{error}</span> : null}
    </>
  );
}
