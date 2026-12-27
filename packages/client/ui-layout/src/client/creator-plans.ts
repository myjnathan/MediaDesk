/** One local agenda per workspace. No background session, AI requests or notifications. */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import type { Work } from './studio-store.ts'

/** Labels shared by the preference form and its conversation excerpt. */
export const memoryLabels = { name: '怎么称呼你', audience: '我的读者', subject: '创作方向', voice: '语言风格', avoid: '避免使用' }
/** Display order of author-controlled fields. */
export const fields = Object.keys(memoryLabels) as (keyof typeof memoryLabels)[]
/** Optional writing context belonging to one profile. */
export type Memory = Record<keyof typeof memoryLabels, string>
/** Empty input values before the author has saved any preferences. */
export const blank: Memory = { name: '', subject: '', voice: '', audience: '', avoid: '' }
/** Foreground reminder tied to one version of a work. */
export type Plan = { id: string; work: string; version: number; title: string; at: number; done: boolean; body?: string }
type Agenda = { memory: Memory | null; plans: Plan[] }
const key = 'mediadesk.agenda.v1'
const changed = 'mediadesk-agenda-changed'
const initial: Agenda = { memory: null, plans: [] }

/**
 * Compose the author-approved writing context for a draft.
 * @param memory - Author's explicitly entered fields.
 * @returns Text suitable for preview in an unsent draft.
 */
export function reference(memory: Memory | null): string {
  return memory ? fields.filter(k => memory[k].trim()).map(k => memoryLabels[k] + '：' + memory[k].trim()).join('\n') : ''
}

function snapshot() {
  try { return localStorage.getItem(key) }
  catch { return 'unavailable' }
}

function parse(raw: string | null) {
  const agenda = (raw === null ? initial : JSON.parse(raw)) as Agenda & { removed?: Plan[]; revision?: string }
  const { memory, removed = [], revision = 'initial' } = agenda
  if (!Array.isArray(agenda.plans) || !Array.isArray(removed) || typeof revision !== 'string' || !revision) throw Error('计划无法读取。')
  const plans = [...agenda.plans, ...removed]
  if (memory !== null && (typeof memory !== 'object' || !fields.every(k => typeof memory[k] === 'string' && memory[k].length <= 240)
    || !reference(memory))) throw Error('请填写至少一项创作偏好。')
  if (!Array.isArray(plans) || plans.some(p => typeof p.id !== 'string' || !p.id || typeof p.work !== 'string'
    || !p.work || !Number.isSafeInteger(p.version) || p.version <= 0 || typeof p.title !== 'string' || !p.title.trim()
    || p.body !== undefined && (typeof p.body !== 'string' || p.body.length > 4000)
    || p.title.length > 120 || typeof p.done !== 'boolean' || !Number.isSafeInteger(p.at) || !Number.isFinite(new Date(p.at).getTime()))
    || new Set(plans.map(p => p.id)).size !== plans.length) throw Error('请填写任务内容和有效时间。')
  return { state: { plans: agenda.plans, memory }, removed, revision }
}

function subscribe(callback: () => void) {
  window.addEventListener(changed, callback)
  window.addEventListener('storage', callback)
  return () => { window.removeEventListener(changed, callback); window.removeEventListener('storage', callback) }
}

/**
 * The planner and task panel both update this snapshot. Missing identifiers become recoverable
 * entries in the same atomic storage write. A concurrent edit invalidates the pending operation.
 * @param stamp - Exact stored state at the time a plan was reviewed.
 * @returns An authoring snapshot and guarded writer.
 */
export function agendaSnapshot(stamp = snapshot()) {
  const { state, removed, revision } = parse(stamp)
  return { state, removed, revision, error: '', save: (patch: Partial<Agenda>) => {
    if (snapshot() !== stamp) throw Error('计划或偏好已在其他窗口更新。请重新核对。')
    const plans = patch.plans ?? state.plans
    const active = new Set(plans.map(row => row.id))
    const archive = [...state.plans, ...removed].filter(row => !active.has(row.id))
    const next = patch.plans ? randomUUID() : revision
    const raw = JSON.stringify({ ...state, ...patch, removed: archive, revision: next })
    parse(raw)
    try { localStorage.setItem(key, raw) }
    catch { throw Error('本机未能保存，请检查可用空间后重试。') }
    window.dispatchEvent(new Event(changed))
    return next
  } }
}

/** @returns The agenda, with removed tasks separated from active reminders. */
export function useAgenda(): ReturnType<typeof agendaSnapshot> {
  const stamp = useSyncExternalStore(subscribe, snapshot)
  return useMemo(() => {
    try { return agendaSnapshot(stamp) }
    catch {
      const error = '无法读取偏好与计划，原数据已保留。'
      return { state: initial, removed: [], revision: '', error, save: () => { throw Error(error) } }
    }
  }, [stamp])
}

/**
 * Include overdue work with today's pending reminders.
 * @param plans - All reminders.
 * @param time - Current local instant.
 * @returns Outstanding through today, including overdue.
 */
export function today(plans: Plan[], time: number): Plan[] {
  const end = new Date(time)
  end.setHours(24, 0, 0, 0)
  return plans.filter(p => !p.done && p.at < end.getTime()).sort((a, b) => a.at - b.at)
}

/**
 * Check a reminder against a particular saved version.
 * @param plan - Task pinned to one work and revision.
 * @param work - The latest candidate.
 * @returns Can this version be marked done?
 */
export function matches(plan: Plan, work?: Work): boolean {
  return work?.id === plan.work && work.revisions[0]?.version === plan.version
}

/**
 * Refresh the local clock while the workspace is open.
 * @returns A local clock accurate to one minute while the app is open.
 */
export function useNow(): number {
  const [now, update] = useState(Date.now)
  useEffect(() => {
    const tick = () => { update(Date.now()) }
    const id = setInterval(tick, 30_000)
    window.addEventListener('focus', tick)
    return () => { clearInterval(id); window.removeEventListener('focus', tick) }
  }, [])
  return now
}
