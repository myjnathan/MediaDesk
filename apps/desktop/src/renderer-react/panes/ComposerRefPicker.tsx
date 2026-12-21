import { useEffect, useRef, useState } from "react";
import { BookOpen, FileText, Image as ImageIcon, Search, Video, X } from "lucide-react";
import { errorText } from "../ipc.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import {
  attachReference,
  libraryCall,
  type ReferenceItem,
} from "./library-api.ts";
import "./library.css";

interface ComposerRefPickerProps {
  open: boolean;
  onClose(): void;
}

export function ComposerRefPicker({ open, onClose }: ComposerRefPickerProps) {
  const accountKey = useCreatorAccountStore((state) => state.account?.currentId ?? "default");
  const previousAccount = useRef(accountKey);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ReferenceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) return;
    setQuery("");
    setItems([]);
    setError("");
  }, [open]);

  useEffect(() => {
    if (previousAccount.current === accountKey) return;
    previousAccount.current = accountKey;
    setQuery("");
    setItems([]);
    setError("");
    onClose();
  }, [accountKey, onClose]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setItems([]);
    setError("");
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open, accountKey]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void libraryCall<{ references: ReferenceItem[] }>({ op: "references", query })
        .then((result) => {
          if (!live) return;
          setItems(Array.isArray(result.references) ? result.references : []);
          setError("");
        })
        .catch((err) => {
          if (!live) return;
          setItems([]);
          setError(errorText(err));
        })
        .finally(() => {
          if (live) setLoading(false);
        });
    }, 60);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [open, query, accountKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function pick(item: ReferenceItem) {
    attachReference({
      name: item.name,
      localText: item.localText,
      reference: item.reference,
      ...(item.folderId ? { folderId: item.folderId } : {}),
      ...(item.folderIds ? { folderIds: item.folderIds } : {}),
      ...(item.topicId ? { topicId: item.topicId } : {}),
    });
    onClose();
  }

  function iconFor(item: ReferenceItem) {
    if (item.kind === "wiki") return <BookOpen aria-hidden="true" size={15} strokeWidth={1.8} />;
    if (item.mediaKind === "image") return <ImageIcon aria-hidden="true" size={15} strokeWidth={1.8} />;
    if (item.mediaKind === "video") return <Video aria-hidden="true" size={15} strokeWidth={1.8} />;
    return <FileText aria-hidden="true" size={15} strokeWidth={1.8} />;
  }

  return (
    <section className="md-ref-picker" role="dialog" aria-label="引用资料">
      <header className="md-ref-picker-head">
        <Search aria-hidden="true" size={14} strokeWidth={1.8} />
        <input
          ref={inputRef}
          aria-label="搜索资料引用"
          placeholder="搜索当前身份的授权资料与专题 Wiki…"
          maxLength={80}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="button" aria-label="关闭引用选择器" onClick={onClose}>
          <X aria-hidden="true" size={14} strokeWidth={1.9} />
        </button>
      </header>
      <div className="md-ref-picker-list" role="listbox" aria-label="可引用资料">
        {loading && items.length === 0 ? (
          <p className="md-ref-picker-note">正在读取当前身份的资料…</p>
        ) : null}
        {error ? <p className="md-source-error" role="alert">{error}</p> : null}
        {!loading && !error && items.length === 0 ? (
          <p className="md-ref-picker-note">没有可引用的资料。先在「资料」授权只读文件夹或建立专题 Wiki。</p>
        ) : null}
        {items.map((item) => (
          <button
            key={`${item.kind}:${item.id}`}
            type="button"
            role="option"
            aria-selected={false}
            className="md-ref-picker-item"
            onClick={() => pick(item)}
          >
            {iconFor(item)}
            <span>
              <strong>{item.title}</strong>
              <small>{item.subtitle}</small>
            </span>
            <em>{item.kind === "wiki" ? "Wiki" : "资料"}</em>
          </button>
        ))}
      </div>
    </section>
  );
}
