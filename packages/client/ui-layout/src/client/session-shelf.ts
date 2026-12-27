/** Relative entries supplied by the active session's workspace listing. */
export interface SessionEntry {
  readonly type: string
  readonly path: string
}

const byName = new Intl.Collator('zh-CN', { numeric: true })

function pathsOf(rows: readonly SessionEntry[], kind: 'file' | 'directory'): string[] {
  const paths = new Set<string>()
  for (const { type, path } of rows) {
    if (type !== kind || /[\\:\0\r\n]/.test(path)) continue
    if (path.split('/').some(part => !part || part.startsWith('.'))) continue
    paths.add(path)
  }
  return [...paths].sort(byName.compare)
}

/**
 * @param rows - Session entries, including nested search results.
 * @returns Distinct visible files in the image picker's natural filename order.
 */
export function sessionFiles(rows: readonly SessionEntry[]): string[] {
  return pathsOf(rows, 'file')
}

/**
 * @param rows - Session entries returned for a directory.
 * @returns Visible folders that can be listed using the same session.
 */
export function sessionDirectories(rows: readonly SessionEntry[]): string[] {
  return pathsOf(rows, 'directory')
}
