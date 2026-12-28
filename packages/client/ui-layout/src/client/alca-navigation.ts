/** Studio destinations keep their existing internal keys for saved works and editing. */
export const pages = ['创作', '资料', '暂存作品', '作品', '运营日历', '任务'] as const

/** Destination within the active project. */
export type Page = typeof pages[number]

/** Shared title for the project rail, breadcrumb and workspace. */
export const pageLabels = {
  创作: '创作台', 资料: '资料索引', 暂存作品: '暂存作品', 作品: '作品库', 运营日历: '运营日历', 任务: '任务',
} as const satisfies Record<Page, string>

/**
 * @param page - The mounted Studio page, retained behind other views.
 * @param views - Current conversation, operations and file visibility.
 * @returns The foreground destination and whether Studio may consume media commands.
 */
export function workspaceView(page: Page, views: {
  operations: boolean
  wide: boolean
  native: boolean
  preview: boolean
}) {
  if (views.wide) return { page: undefined, title: '小雀', mediaHidden: true }
  if (views.operations) return { page: undefined, title: '内容运营', mediaHidden: true }
  if (views.native) return { page: undefined, title: '会话文件', mediaHidden: true }
  if (views.preview) return { page: undefined, title: '文件预览', mediaHidden: true }
  return { page, title: pageLabels[page], mediaHidden: false }
}

/**
 * @param works - Temporary works in the current project.
 * @param editions - Unscheduled platform editions in the same project.
 * @returns A complete count, or no badge if either source is unavailable.
 */
export function draftCount(works: number | undefined, editions: number | undefined) {
  return works === undefined || editions === undefined ? undefined : works + editions
}
