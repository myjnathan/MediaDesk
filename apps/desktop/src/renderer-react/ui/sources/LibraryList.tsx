import type { ReactNode } from "react";
import { BookMarked, ChevronLeft, FileText, Folder, Search } from "lucide-react";

export interface LibraryListItem {
  key: string;
  title: string;
  subtitle: string;
  icon: "page" | "wiki" | "folder";
  chosen: boolean;
  onSelect: () => void;
}

interface LibraryListProps {
  heading: string;
  action?: ReactNode;
  showSearch: boolean;
  query: string;
  searchPlaceholder: string;
  onQuery: (value: string) => void;
  searchBusy?: boolean;
  breadcrumb?: string;
  parentLabel?: string;
  onParent?: () => void;
  items: LibraryListItem[];
  emptyText: string;
}

export function LibraryList({
  heading,
  action,
  showSearch,
  query,
  searchPlaceholder,
  onQuery,
  searchBusy = false,
  breadcrumb,
  parentLabel,
  onParent,
  items,
  emptyText,
}: LibraryListProps) {
  return (
    <div className="archive-inventory">
      <div className="archive-inventory-head">
        <b>{heading}</b>
        <span className="fill" />
        {action}
      </div>
      {showSearch ? (
        <label className="archive-search">
          <Search size={16} strokeWidth={1.8} aria-hidden="true" />
          <input
            value={query}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            onChange={(event) => onQuery(event.target.value)}
          />
        </label>
      ) : null}
      {breadcrumb ? (
        <div className="archive-crumbs">
          {onParent ? (
            <button
              type="button"
              className="soft"
              style={{ minHeight: 0, padding: "4px 8px", fontSize: 12 }}
              title={parentLabel ?? "上一级"}
              onClick={onParent}
            >
              <ChevronLeft size={13} aria-hidden="true" />
              {parentLabel ?? "上一级"}
            </button>
          ) : null}
          <span>{breadcrumb}</span>
        </div>
      ) : null}
      <div className="archive-list" role="list" aria-busy={searchBusy}>
        {items.length === 0 ? (
          <p className="archive-list-empty">{searchBusy ? "正在搜索…" : emptyText}</p>
        ) : (
          items.map((item) => (
            <button
              type="button"
              role="listitem"
              key={item.key}
              className={item.chosen ? "archive-item chosen" : "archive-item"}
              aria-pressed={item.chosen}
              title={item.subtitle ? `${item.title} · ${item.subtitle}` : item.title}
              onClick={item.onSelect}
            >
              <i className="item-thumb" aria-hidden="true">
                {item.icon === "wiki" ? (
                  <BookMarked size={22} strokeWidth={1.6} />
                ) : item.icon === "folder" ? (
                  <Folder size={22} strokeWidth={1.6} />
                ) : (
                  <FileText size={22} strokeWidth={1.6} />
                )}
              </i>
              <span>
                {item.title}
                <small>{item.subtitle}</small>
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
