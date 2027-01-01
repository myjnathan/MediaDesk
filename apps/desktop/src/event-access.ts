import { app, net } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { issueGrant, openGrant } from './event-grant.ts'
import { eventService } from './event-service.ts'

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

export async function eventAccess(owner: Electron.WebContents, project: string, request: unknown, active: () => boolean) {
  if (!request || typeof request !== 'object' || !('op' in request)) throw Error('无效的活动操作。')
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
    return issueGrant(await mediaVault(), project, request.scope, { path: file.path, size: file.size, modified: file.modified })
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
    request.op === 'channels' || request.op === 'visual' || request.op === 'frame') && 'file' in request) {
    const file = await resolve(request.file)
    const options = request.op === 'visual'
      ? { helper: join(process.resourcesPath, 'runtime', 'bin', 'MuseRead') }
      : {}
    return eventService({ ...request, file }, active, options)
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
    return eventService({ ...request, clips }, active)
  }
  return eventService(request, active)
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
