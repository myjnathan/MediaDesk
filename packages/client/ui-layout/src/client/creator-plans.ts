/** One local agenda per workspace. No background session, AI requests or notifications. */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { latest, platforms, type Work, type Channel, type Copy } from './studio-store.ts'

/** Labels shared by the preference form and its conversation excerpt. */
export const memoryLabels = { name: '怎么称呼你', audience: '我的读者', subject: '创作方向', voice: '语言风格', avoid: '避免使用' }
/** Display order of author-controlled fields. */
export const fields = Object.keys(memoryLabels) as (keyof typeof memoryLabels)[]
/** Optional writing context belonging to one profile. */
export type Memory = Record<keyof typeof memoryLabels, string>
/** Empty input values before the author has saved any preferences. */
export const blank: Memory = { name: '', subject: '', voice: '', audience: '', avoid: '' }
/** Local platform copy with ordered project references, never attachment bytes or credentials. */
export type Edition = Copy & { checked?: boolean; channel: Channel; media: string[]; account?: { id: string; name: string } | undefined }
/** Foreground reminder tied to one version of a work. */
export type Plan = {
  id: string
  work: string
  version: number
  title: string
  at: number
  done: boolean
  body?: string
  edition?: Edition
  recap?: string
}
/** In-progress local arrangement. Partial text and incomplete date inputs are intentional. */
export type Pending = { work: string; version: number; planId?: string; edition: Edition; date: string; time: string; note: string }
type Agenda = { pending?: Pending[]; memory: Memory | null; plans: Plan[]; notebook?: string }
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

const samplePage = /^Sample-(?:zh-[0-4]|en-[0-3])\.jpg$/
const localFile = /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(?:txt|md|docx|pptx|xlsx|pdf|png|mp4)$/
const identity = /^(?:default|project|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/

function validEdition(copy: Edition | null, editing = false) {
  const account = copy?.account
  return copy && platforms.includes(copy.channel) && typeof copy.title === 'string' && (editing || !!copy.title.trim())
    && typeof copy.body === 'string' && (editing || !!copy.body.trim()) && typeof copy.tags === 'string'
    && (copy.checked === undefined || typeof copy.checked === 'boolean')
    && Array.isArray(copy.media) && copy.media.length <= 12
    && copy.media.every(file => typeof file === 'string' && (samplePage.test(file) || localFile.test(file)))
    && (account === undefined || (copy.channel === '小红书' || copy.channel === '抖音')
      && typeof account.id === 'string' && identity.test(account.id)
      && typeof account.name === 'string' && !!account.name.trim() && account.name.length <= 32)
}

/**
 * @param draft - Platform draft within the project.
 * @returns An unambiguous slot for one work version, account and optional plan adjustment.
 */
export function draftSlot(draft: Pending) {
  return JSON.stringify([draft.work, draft.version, draft.planId, draft.edition.channel, draft.edition.account?.id])
}

/**
 * @param pending - Local platform drafts, if any.
 * @param work - The saved work displayed in publication preparation.
 * @returns Only the draft belonging to this exact account, or an unassigned draft for a regular work.
 */
export function preparationDraft(pending: Pending[] | undefined, work: Work) {
  const version = latest(work).version
  return pending?.find(row => !row.planId && row.work === work.id && row.version === version
    && row.edition.channel === work.channel && row.edition.account?.id === work.edition?.account)
}

function parse(raw: string | null) {
  const agenda = (raw === null ? initial : JSON.parse(raw)) as Agenda & { removed?: Plan[]; revision?: string }
  const { memory, notebook, pending, removed = [], revision = 'initial' } = agenda
  if (pending !== undefined && (!Array.isArray(pending) || pending.some(draft =>
    typeof draft.work !== 'string' || !draft.work || !Number.isSafeInteger(draft.version) || draft.version <= 0
    || draft.planId !== undefined && (typeof draft.planId !== 'string' || !draft.planId)
    || !validEdition(draft.edition, true)
    || typeof draft.date !== 'string' || !/^(?:\d{4,}-\d{2}-\d{2})?$/.test(draft.date)
    || typeof draft.time !== 'string' || !/^(?:\d{2}:\d{2})?$/.test(draft.time)
    || typeof draft.note !== 'string' || draft.note.length > 4000)
    || new Set(pending.map(draftSlot)).size !== pending.length)) throw Error('无法读取待安排的平台稿。')
  if (notebook !== undefined && (typeof notebook !== 'string' || notebook.length > 4000)) throw Error('运营笔记无法读取。')
  if (!Array.isArray(agenda.plans) || !Array.isArray(removed) || typeof revision !== 'string' || !revision) throw Error('计划无法读取。')
  const plans = [...agenda.plans, ...removed]
  if (memory !== null && (typeof memory !== 'object' || !fields.every(k => typeof memory[k] === 'string' && memory[k].length <= 240)
    || !reference(memory))) throw Error('请填写至少一项创作偏好。')
  if (!Array.isArray(plans) || plans.some(p => typeof p.id !== 'string' || !p.id || typeof p.work !== 'string'
    || !p.work || !Number.isSafeInteger(p.version) || p.version <= 0 || typeof p.title !== 'string' || !p.title.trim()
    || p.body !== undefined && (typeof p.body !== 'string' || p.body.length > 4000)
    || p.edition !== undefined && !validEdition(p.edition)
    || p.recap !== undefined && (typeof p.recap !== 'string' || p.recap.length > 4000)
    || p.title.length > 120 || typeof p.done !== 'boolean' || !Number.isSafeInteger(p.at) || !Number.isFinite(new Date(p.at).getTime()))
    || new Set(plans.map(p => p.id)).size !== plans.length) throw Error('请填写任务内容和有效时间。')
  const state = { plans: agenda.plans, memory, ...(pending && { pending }), ...(notebook === undefined ? {} : { notebook }) }
  return { state, removed, revision }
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
    if (patch.plans) {
      const slots = new Set<string>()
      for (const plan of plans) {
        if (!plan.edition) continue
        const slot = JSON.stringify([plan.work, plan.version, plan.at, plan.edition.channel, plan.edition.account?.id])
        if (slots.has(slot)) throw Error('日历中已有这条计划。请换个时间或调整原计划。')
        slots.add(slot)
      }
    }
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
