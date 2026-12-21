import { useState } from "react";
import { WorkShelf } from "../components/WorkShelf.tsx";

export function LibraryPane() {
  const [query, search] = useState("");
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
      <WorkShelf query={query} />
    </div>
  );
}
