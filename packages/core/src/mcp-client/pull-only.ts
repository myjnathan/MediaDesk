export const PULL_ONLY_VERBS = [
  "create",
  "write",
  "update",
  "delete",
  "append",
  "patch",
  "move",
  "archive",
  "share",
  "remove",
] as const;

// A verb at a namespace boundary: "notion_delete_page", "Update a page".
// Input is normalised to snake_case first so "patchPage" is also caught.
export const WRITE_TOOL_PATTERN: RegExp = new RegExp(
  `(?:^|[^a-z0-9])(?:${PULL_ONLY_VERBS.join("|")})(?:$|[^a-z0-9])`,
);

function normalize(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

export function isWriteCapableTool(tool: { name: string; description?: string }): boolean {
  if (WRITE_TOOL_PATTERN.test(normalize(tool.name))) return true;
  return typeof tool.description === "string" && WRITE_TOOL_PATTERN.test(normalize(tool.description));
}
