import { useEffect, useMemo, useState } from 'react'
import { readCopy } from './studio-media.ts'
import { useStudioEvent } from './useStudioEvent.ts'

type Target = { platform: string; workId: string; version: number; title: string; body: string; files: string[] }
type Account = { id?: string; name?: string }
type AccountInfo = { id: string; name: string }
type Directory = { kind: string; current?: string; options?: Account[] }
type Snapshot = {
  generation: object
  scope: object
  urls: Map<string, string>
  account?: AccountInfo
  binding?: { account: string; digest: string }
  error?: string
}
async function hash(data: ArrayBuffer) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}
async function currentAccount(platform: string): Promise<AccountInfo> {
  const bridge = (window as Window & { mediaDeskPlatforms?: (request: object) => Promise<Directory> })
    .mediaDeskPlatforms
  const list = await bridge?.({ op: 'accounts', platform })
  const row = list?.kind === 'accounts' && list.options?.find(v => v.id === list.current)
  if (!row || !row.id || !row.name || !row.name.trim()) throw Error()
  return { id: row.id, name: row.name }
}

// A snapshot is only live for this exact account, chosen subset and work revision.
// The same Blob is used for the thumbnail and digest; no secrets or image data enter history.
export function useHandoffPreview(
  target: Target,
  enabled: boolean,
  attempt: number,
  stamp: string,
  previews: Set<string>,
) {
  const [epoch, bump] = useState(0)
  const [switching, switchAccount] = useState(false)
  const [snapshot, set] = useState<Snapshot>()
  const [invalid, expire] = useState<string>()
  const required = target.platform === 'red' || target.platform === 'douyin'
  const scopeKey =
    required && enabled && !switching
      ? JSON.stringify([
        epoch,
        attempt,
        stamp,
        target.platform,
        target.workId,
        target.version,
        target.title,
        target.body,
        [...previews],
      ])
      : ''
  const key = scopeKey ? JSON.stringify([scopeKey, target.files]) : ''
  const invalidated = !!key && key === invalid
  const validating = !!key && !invalidated
  // Retain only the small previews for this work. The main process re-reads each file before handoff.
  const scope = useMemo(
    () => new Map<string, { url: string; digest: string; size: number }>(),
    [scopeKey, validating],
  )
  const generation = useMemo(() => ({ key }), [key, scope])
  const ready = snapshot?.generation === generation && validating ? snapshot : undefined
  useEffect(
    () => () => {
      for (const row of scope.values()) URL.revokeObjectURL(row.url)
      scope.clear()
    },
    [scope],
  )
  const binding = invalidated ? undefined : ready?.binding
  const latest = useStudioEvent(() => binding)
  const accountAction = useStudioEvent((pending: boolean) => {
    switchAccount(pending)
    if (!pending) bump(n => n + 1)
  })
  useEffect(() => {
    if (!required) return
    const reset = () => { bump(n => n + 1) }
    window.addEventListener('mediadesk:projects-changed', reset)
    return () => { window.removeEventListener('mediadesk:projects-changed', reset) }
  }, [required])
  useEffect(() => {
    if (!validating) return
    let live = true
    let failed = false
    const alive = () => live && !failed
    const fail = (error: string) => {
      if (!live) return
      live = false
      set({ generation, scope, urls: new Map(), error })
    }
    const timer = window.setTimeout(() => { fail('核对超时。请重新核对附件，或先进入后台。') }, 8000)
    type Row = { size: number; digest: string; item?: File }
    const operation = async () => {
      const { platform, workId, version, title, body, files } = target
      const account = await currentAccount(platform)
      if (!alive()) return
      const limit = 32 * 1024 * 1024
      const rows = Array.from({ length: files.length }, (): Row | undefined => undefined)
      let next = 0
      let total = 0
      const worker = async () => {
        while (alive()) {
          const index = next++
          if (index >= files.length) return
          const file = files[index]
          if (file === undefined) return
          const cached = scope.get(file)
          if (cached) {
            total += cached.size
            if (total > limit) throw Error()
            rows[index] = { size: cached.size, digest: cached.digest }
            continue
          }
          try {
            const item = await readCopy(file)
            if (!alive()) return
            if (!item.size) throw Error()
            total += item.size
            if (total > limit) throw Error()
            const digest = await hash(await item.arrayBuffer())
            if (!alive()) return
            rows[index] = { size: item.size, digest, item }
          } catch (error) {
            failed = true
            throw error
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, files.length) }, () => worker()))
      if (!alive()) return
      const ordered: Row[] = []
      for (let index = 0; index < files.length; index++) {
        const row = rows[index]
        if (!row) throw Error()
        ordered.push(row)
      }
      const hashes = ordered.map(row => row.digest)
      let used = Array.from(scope.values()).reduce((sum, row) => sum + row.size, 0)
      const pending: { file: string; row: Row }[] = []
      for (let index = 0; index < files.length; index++) {
        const file = files[index]
        const row = ordered[index]
        if (file === undefined || row === undefined) continue
        if (!row.item || !previews.has(file)) continue
        if (row.size > 4 * 1024 * 1024 || used + row.size > 16 * 1024 * 1024) throw Error()
        used += row.size
        pending.push({ file, row })
      }
      for (const { file, row } of pending) {
        if (!row.item) continue
        scope.set(file, { url: URL.createObjectURL(row.item), digest: row.digest, size: row.size })
      }
      const fields = [platform, account.id, workId, version, title, body, files, hashes]
      const digest = await hash(new TextEncoder().encode(JSON.stringify(fields)).buffer)
      if (!alive()) return
      const urls = new Map(Array.from(scope, ([name, row]) => [name, row.url]))
      set({ generation, scope, account, binding: { account: account.id, digest }, urls })
    }
    void operation()
      .catch(() => { fail('无法核对本机账号或附件，请检查后重新核对。') })
      .finally(() => { window.clearTimeout(timer) })
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [generation, scope, validating])
  const message = invalidated
    ? '请重新核对附件和本机账号。'
    : (ready?.error ??
      (ready?.account
        ? '本机账号 · ' + ready.account.name + '　请在官网核对实际登录身份。'
        : switching
          ? '正在切换本机账号…'
          : '正在核对本机账号和附件…'))
  return {
    required,
    binding,
    invalidated,
    accountAction,
    message,
    urls: snapshot?.scope === scope ? snapshot.urls : undefined,
    current: () => !required || (!!binding && latest() === binding),
    invalidate: () => { expire(key) },
  }
}
