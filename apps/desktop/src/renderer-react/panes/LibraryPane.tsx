import { useEffect, useState } from "react";
import { WORKS_FILTERS, type WorksFilter } from "../components/works-filter.ts";
import { WorkShelf } from "../components/WorkShelf.tsx";
import { subscribeFinderFocus } from "../story/finder-focus.ts";

export function LibraryPane() {
  const [query, search] = useState("");
  const [filter, setFilter] = useState<WorksFilter>("all");

  useEffect(() => subscribeFinderFocus((focus) => {
    if (focus.kind === "work") setFilter("all");
  }), []);

  return (
    <div className="md-library">
      <div className="shelf-bar">
        <h2>作品</h2>
        <input
          type="search"
          aria-label="查找作品"
          placeholder="查找作品"
          value={query}
          onChange={(event) => search(event.target.value)}
        />
      </div>
      <div className="md-works-filter" role="group" aria-label="作品类型">
        {WORKS_FILTERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            data-works-filter={id}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <WorkShelf query={query} filter={filter} />
    </div>
  );
}
