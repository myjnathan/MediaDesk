import { app, net } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { issueGrant, openGrant } from './event-grant.ts'
import { cancelEventRequest, eventService, openEventRequest } from './event-service.ts'

import { localVault } from './event-vault.ts'

let pending: ReturnType<typeof localVault> | undefined
function mediaVault() {
  pending ??= localVault(app.getPath('userData')).catch((error: unknown) => {
    pending = undefined
    throw error
  })
  return pending
}

type Ref = { ticket: string; scope: string }
const leases = new WeakMap<Electron.WebContents, Map<string, Ref>>()

function reference(value: unknown): value is Ref {
  return !!value && typeof value === 'object' && 'ticket' in value && typeof value.ticket === 'string' &&
    'scope' in value && typeof value.scope === 'string'
}

function hasPicture(value: unknown): value is { picture: { file: unknown } } {
  return !!value && typeof value === 'object' && 'picture' in value && !!value.picture &&
    typeof value.picture === 'object' && 'file' in value.picture
}

function requestIdOf(request: unknown): string | undefined {
  if (!request || typeof request !== 'object' || !('requestId' in request) || request.requestId === undefined) return undefined
  if (typeof request.requestId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(request.requestId)) throw Error('无效的请求标识。')
  return request.requestId
}

/**
 * Cancels an in-flight event request only within its owner and project.
 * @param owner - Requesting Desktop page identity.
 * @param project - Project owning the request.
 * @param requestId - Renderer-supplied request identifier.
 * @returns Whether a matching request was aborted.
 */
export function cancelEventAccess(owner: Electron.WebContents, project: string, requestId: string): boolean {
  return cancelEventRequest(owner, project, requestId)
}

export async function eventAccess(owner: Electron.WebContents, project: string, request: unknown, active: () => boolean) {
  if (!request || typeof request !== 'object' || !('op' in request)) throw Error('无效的活动操作。')
  const requestId = requestIdOf(request)
  const handle = requestId ? openEventRequest(owner, project, requestId) : undefined
  const call = (next: unknown, options: { helper?: string } = {}) =>
    eventService(next, active, {
      ...options,
      project,
      cycleStateDir: join(app.getPath('userData'), 'cycle-queues'),
      ...(handle ? { signal: handle.signal } : {}),
    })
  try {
    if (handle?.signal.aborted) throw Error('已取消当前操作。')
    const resolve = async (file: unknown) => reference(file) ? openGrant(await mediaVault(), project, file.scope, file.ticket) : file
    const scopes = new Set<string>()
    const sameScope = (file: unknown) => {
      if (!reference(file)) return
      if (scopes.size && !scopes.has(file.scope)) throw Error('配画与原声必须来自同一授权范围。')
      scopes.add(file.scope)
    }
    if (request.op === 'grant' && 'scope' in request && typeof request.scope === 'string' && 'file' in request) {
      const file = request.file
      if (!file || typeof file !== 'object' || !('path' in file) || typeof file.path !== 'string' ||
        !('size' in file) || typeof file.size !== 'number' || !('modified' in file) || typeof file.modified !== 'number') throw Error('无效素材')
      return await issueGrant(await mediaVault(), project, request.scope, { path: file.path, size: file.size, modified: file.modified })
    }
    if (request.op === 'resume' && reference(request)) {
      const { name, size, modified } = await openGrant(await mediaVault(), project, request.scope, request.ticket)
      if (!active()) throw Error('项目已切换')
      const urls = leases.get(owner) ?? new Map<string, Ref>()
      const url = '/_event/' + randomUUID()
      urls.set(url, { scope: request.scope, ticket: request.ticket })
      if (urls.size > 512) urls.delete(urls.keys().next().value ?? '')
      leases.set(owner, urls)
      return { url, name, size, modified }
    }
    if ((request.op === 'transcribe' || request.op === 'scenes' || request.op === 'align' ||
      request.op === 'channels' || request.op === 'visual' || request.op === 'frame' ||
      request.op === 'radio-qc' || request.op === 'radio-style') && 'file' in request) {
      const file = await resolve(request.file)
      const options = request.op === 'visual'
        ? { helper: join(process.resourcesPath, 'runtime', 'bin', 'MuseRead') }
        : {}
      if (handle?.signal.aborted) throw Error('已取消当前操作。')
      return await call({ ...request, file }, options)
    }
    if (request.op === 'radio-preview' && 'voiceClip' in request) {
      const voiceClip = request.voiceClip
      if (voiceClip && typeof voiceClip === 'object' && 'file' in voiceClip) {
        const file = await resolve(voiceClip.file)
        const next = { ...request, voiceClip: { ...voiceClip, file } }
        if (handle?.signal.aborted) throw Error('已取消当前操作。')
        return await call(next)
      }
      return await call(request)
    }
    if (request.op === 'radio-mix' && 'clips' in request && Array.isArray(request.clips) && request.clips.length <= 500) {
      const resolveTrack = async (track: unknown): Promise<unknown> => {
        if (!track || typeof track !== 'object' || !('file' in track)) return track
        sameScope(track.file)
        return { ...track, file: await resolve(track.file) }
      }
      const clips = await Promise.all(request.clips.map(async (clip: unknown) => {
        if (!clip || typeof clip !== 'object' || !('file' in clip)) return clip
        sameScope(clip.file)
        return { ...clip, file: await resolve(clip.file) }
      }))
      const host = 'host' in request ? await resolveTrack(request.host) : undefined
      const ambience = 'ambience' in request ? await resolveTrack(request.ambience) : undefined
      const music = 'music' in request ? await resolveTrack(request.music) : undefined
      const next = {
        ...request, clips,
        ...(host !== undefined ? { host } : {}),
        ...(ambience !== undefined ? { ambience } : {}),
        ...(music !== undefined ? { music } : {}),
      }
      if (handle?.signal.aborted) throw Error('已取消当前操作。')
      return await call(next)
    }
    if (request.op === 'pro-render-edit' && 'clips' in request && Array.isArray(request.clips) && request.clips.length <= 200) {
      const clips = await Promise.all(request.clips.map(async (clip: unknown) => {
        if (!clip || typeof clip !== 'object' || !('file' in clip)) return clip
        sameScope(clip.file)
        return { ...clip, file: await resolve(clip.file) }
      }))
      if (handle?.signal.aborted) throw Error('已取消当前操作。')
      return await call({ ...request, clips })
    }
    if (request.op === 'pro-codevideo') {
      const next: Record<string, unknown> = { ...request }
      if ('plate' in request && request.plate && typeof request.plate === 'object' && 'file' in request.plate) {
        const plate = request.plate
        next.plate = { ...plate, file: await resolve(plate.file) }
      }
      if ('foreground' in request && request.foreground && typeof request.foreground === 'object' && 'file' in request.foreground) {
        const foreground = request.foreground
        next.foreground = { ...foreground, file: await resolve(foreground.file) }
      }
      if ('heroPng' in request && request.heroPng && typeof request.heroPng === 'object' && 'file' in request.heroPng) {
        const heroPng = request.heroPng
        next.heroPng = { ...heroPng, file: await resolve(heroPng.file) }
      }
      if (handle?.signal.aborted) throw Error('已取消当前操作。')
      return await call(next)
    }
    if (request.op === 'multi-render-batch' && 'sourceClip' in request && request.sourceClip &&
      typeof request.sourceClip === 'object' && 'file' in request.sourceClip) {
      const sourceClip = request.sourceClip
      sameScope(sourceClip.file)
      const next = { ...request, sourceClip: { ...sourceClip, file: await resolve(sourceClip.file) } }
      if (handle?.signal.aborted) throw Error('已取消当前操作。')
      return await call(next)
    }
    if (request.op === 'render' && 'clips' in request && Array.isArray(request.clips) && request.clips.length <= 500) {
      const clips = await Promise.all(request.clips.map(async (clip: unknown) => {
        if (!clip || typeof clip !== 'object' || !('file' in clip)) return clip
        if (hasPicture(clip)) {
          sameScope(clip.file)
          sameScope(clip.picture.file)
          return { ...clip, file: await resolve(clip.file), picture: { ...clip.picture, file: await resolve(clip.picture.file) } }
        }
        return { ...clip, file: await resolve(clip.file) }
      }))
      if (handle?.signal.aborted) throw Error('已取消当前操作。')
      return await call({ ...request, clips })
    }
    return await call(request)
  } finally {
    handle?.dispose()
  }
}

export async function eventStream(owner: Electron.WebContents, project: string, request: Request) {
  const ref = leases.get(owner)?.get(new URL(request.url).pathname)
  if (!ref || request.method !== 'GET') return new Response(null, { status: 404 })
  try {
    const file = await openGrant(await mediaVault(), project, ref.scope, ref.ticket)
    const range = request.headers.get('Range')
    const raw = await net.fetch(pathToFileURL(file.path).href, { headers: range ? { Range: range } : {} })
    const headers = new Headers(raw.headers)
    headers.set('Cache-Control', 'no-store')
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox")
    headers.set('X-Content-Type-Options', 'nosniff')
    return new Response(raw.body, { status: raw.status, headers })
  } catch {
    return new Response(null, { status: 404 })
  }
}
