/** Read the foreground editor on demand. No paths, commands or writes are accepted from the CLI. */
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import { DESKTOP_IPC } from './ipc.ts'

const unavailable = { ok: false, message: '当前创作台不可用，请打开 Alca 并返回需要查看的作品。' }

/**
 * Bind one local, owner-only socket to a running application instance.
 * @param directory - Electron userData for this instance.
 * @param foreground - Resolve again at reply time to reject stale panes.
 * @returns Reply routing and shutdown hooks for the desktop main process.
 */
export function serveCurrentStudio(directory: string, foreground: () => WebContents | undefined) {
  const pending = new Map<string, (owner?: WebContents, value?: unknown) => void>()
  const root = mkdtempSync('/tmp/alca-')
  const endpoint = join(root, 'current')
  const pointer = join(directory, 'studio-current')
  const temporary = pointer + '.' + randomUUID()
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy())
    const owner = foreground()
    if (!owner || owner.isDestroyed() || !owner.getURL().startsWith('dsh-app://app/') || pending.size >= 8) {
      socket.end(JSON.stringify(unavailable))
      return
    }
    const id = 'current-' + randomUUID()
    const frame = owner.mainFrame
    const finish = (sender?: WebContents, value?: unknown) => {
      if (!pending.delete(id)) return
      clearTimeout(timer)
      const live = sender === owner && !owner.isDestroyed() && owner === foreground() && frame === owner.mainFrame
      let answer = JSON.stringify(unavailable)
      if (live && value && typeof value === 'object' && 'ok' in value && value.ok === true && 'data' in value) {
        try {
          const json = JSON.stringify({ ok: true, data: value.data })
          if (json.length < 65536) answer = json
        } catch { /* malformed reply */ }
      }
      socket.end(answer)
    }
    const timer = setTimeout(finish, 3000)
    pending.set(id, finish)
    socket.once('close', () => { finish() })
    try {
      owner.send(DESKTOP_IPC.studioRequest, {
        requestId: id, expiresAt: Date.now() + 3000, sessionId: '', args: { area: 'media', action: 'get' },
      })
    } catch { finish() }
  })
  const close = () => {
    for (const finish of pending.values()) finish()
    server.close()
    try {
      if (readFileSync(pointer, 'utf8') === endpoint) rmSync(pointer)
    } catch { /* entry already removed */ }
    rmSync(temporary, { force: true })
    rmSync(root, { recursive: true, force: true })
  }
  server.once('error', close)
  server.listen(endpoint, () => {
    try {
      writeFileSync(temporary, endpoint, { flag:'wx', mode:0o600 })
      renameSync(temporary, pointer)
    } catch { close() }
  })
  return {
    close,
    reply(sender: WebContents, id: unknown, value: unknown) {
      if (typeof id !== 'string') return false
      const receive = pending.get(id)
      if (!receive) return false
      receive(sender, value)
      return true
    },
  }
}
