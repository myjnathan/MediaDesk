/** Project the saved tools into one searchable catalog without persisting a second enabled state. */
import { missing, proposal, resolveTool, skillIds, skills, sources, type Page, type Preferences } from './creator-tools.ts'
import { latest, type Work } from './studio-store.ts'

/** Studio-owned names, in navigation order. */
export const sectionNames = {
  home: '推荐', suites: '套件', skills: '技能', connectors: '连接器', plugins: '插件', active: '已启用',
} as const
/** The active filter remains local to the open dialog. */
export type Section = keyof typeof sectionNames
/** Reference to an existing skill, kit, connection or bundle. */
export type CatalogItem = {
  id: string
  page: Page | 'plugins'
  name: string
  summary: string
  status: string
  enabled: boolean
  origin: string
  blocked?: string
}

function status(enabled: boolean) {
  return enabled ? '已启用' : '未启用'
}

/**
 * Enumerate live preferences, including disabled entries, without copying notes into the search index.
 * @param state - Current project preferences.
 * @returns Categories and labels for display.
 */
export function catalog(state: Preferences): CatalogItem[] {
  const items: CatalogItem[] = []
  const origin = 'MediaDesk · 内置'
  for (const kit of state.kits) {
    const absent = missing(state, kit)
    const steps: string[] = kit.steps.map(id => skills[id][0])
    if (kit.personal) steps.push(state.personal?.find(row => row.id === kit.personal)?.name ?? '已移除的个人技能')
    if (kit.source) steps.push(sources[kit.source])
    items.push({ id: kit.id, page: 'suites', name: kit.name, summary: steps.join(' → '),
      status: absent.length ? '缺少依赖' : status(kit.enabled), enabled: kit.enabled && !absent.length,
      origin: ['review', 'plan', 'notes'].includes(kit.id) ? origin : '我定制的',
      blocked: absent.length ? '缺少 ' + absent.join('、') : '' })
  }
  for (const id of skillIds) {
    const enabled = !state.disabled.includes(id)
    const [name, summary] = skills[id]
    items.push({ id, name, page: 'skills', summary, origin, enabled, status: status(enabled) })
  }
  for (const row of state.personal ?? []) items.push({
    id: row.id, page: 'skills', name: row.name, summary: row.about || row.text.slice(0, 72),
    origin: '个人写作要求', status: row.enabled ? '仅加入草稿' : '未启用', enabled: row.enabled,
  })
  for (const id of ['examples', 'notes'] as const) {
    const enabled = !!state[id]
    items.push({ id, page: 'connectors', name: sources[id], origin, enabled,
      summary: id === 'notes' ? state.notes?.name ?? '只读引用一份本机文本或 Markdown 笔记' : '使用内置的摄影选题笔记',
      status: enabled ? '已连接 · 只读' : '未连接' })
  }
  return items
}

function fold(text: string) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()
}

/**
 * Search titles, readable ids, source names, summaries and statuses.
 * @param rows - Available tools.
 * @param query - Space-separated words.
 * @returns Matching tools, title matches first.
 */
export function searchCatalog(rows: CatalogItem[], query: string): CatalogItem[] {
  const terms = fold(query.trim()).split(/\s+/u)
  const found = []
  for (const item of rows) {
    const title = fold(item.name)
    const words = fold([item.id, item.origin, sectionNames[item.page], item.status, item.summary, item.blocked].join(' '))
    const ranks = terms.map(term => {
      if (title.startsWith(term)) return 0
      if (title.includes(term)) return 1
      let index = 0
      for (const ch of title) if (ch === term[index]) index++
      if (index === term.length) return 2
      if (words.includes(term)) return 3
      return 4
    })
    if (ranks.every(rank => rank < 4)) found.push({ item, rank: Math.max(...ranks) })
  }
  return found.sort((a, b) => a.rank - b.rank).map(match => match.item)
}

/**
 * Compute an offline sample using the selected revision, with no edits or account operations.
 * @param work - Current saved work.
 * @param pages - Revision assets.
 * @param tool - Resolved local action.
 * @returns Results or reviewed text to be added to the composer.
 */
export function trial(work: Work, pages: string[], tool: NonNullable<ReturnType<typeof resolveTool>>): string {
  const current = latest(work)
  const results: string[] = tool.kit.steps.map(id => {
    if (id === 'short') return proposal(work, id).body
    if (id === 'title') return proposal(work, id).title
    if (id === 'check') return '正文 ' + Array.from(current.body).length + ' 字符 · ' + pages.length + ' 份素材 · ' + (current.tags.match(/#[^\s#]+/g)?.length ?? 0) + ' 个话题'
    if (id === 'proof') return pages.map((name, i) => String(i + 1) + '. ' + name).join('\n') || '当前版本没有配图或视频。'
    return '围绕「' + current.title + '」试做一期对照。给出两种做法，邀请读者先选一个，再揭晓你的选择和原因。'
  })
  if (tool.personal) results.push('写作要求 · 仅供预览，尚未执行\n' + tool.personal.text)
  if (tool.note) results.push('只读参考\n' + tool.note)
  return results.join('\n\n')
}
