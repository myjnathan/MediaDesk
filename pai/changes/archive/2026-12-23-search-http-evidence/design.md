# Design: Search relevance HTTP evidence

## Search endpoint boundary

- `wikiSearchUrl(query, env)` is the single URL builder for wiki. Normal builds always use `https://zh.wikipedia.org/w/api.php`.
- Test override is gated by `MEDIADESK_E2E === "1"` and a non-empty loopback-only `http:` base URL without credentials/path/query/fragment or surrounding whitespace; E2E without a base fails closed instead of falling back to public wiki. It rebuilds `/w/api.php` and query parameters with `URLSearchParams`.
- Invalid override throws during URL construction, inside `research`'s existing try/catch, before `fetch`; source list is empty and notice reports搜索失败.

## Same-query checkpoint reuse

- `story-bilingual.ts` prefetch records the normalized query in a per-generation searched-query set along with sources/notice. A-B-A sequences reuse each already searched query regardless of whether sources is empty or a later query overwrote `toolState.query`; otherwise empty results repeat wiki requests and duplicate notices.
- Different queries still search and append new sources/notice.

## Isolated E2E

- `smoke-search-relevance.mjs` starts two loopback servers: fixed wiki HTTP JSON keyed by `srsearch`, and local LLM fixture for formal story generation. No real platform account or external network is involved.
- Two prompts run through the real textarea and generation route; works are opened via 作品列表 → 作品详情. The gap fixture drives A (no-result) → B (HTTP 503) → A again to verify multi-query reuse, and returns distinct notices for A's gap and B's failure.
- Relevance case asserts two source lines, excluded off-topic rows; gap case asserts zero source lines, single notice, no citation markers. Both scroll the actual `.md-dialog-body` to bottom and assert target text is above sticky footer before screenshots.
- L3 screenshots are local visual evidence only, not proof of real public wiki, real model quality, or product acceptance.
