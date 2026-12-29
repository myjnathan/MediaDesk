/** Private handoff journal for a newly created project's first mount. Never stores an approval. */
import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FirstDraft } from './studio-channel.ts'

type Destination = { id: string; home: string }

/** A project-local receipt exists only between creation and a completed renderer handshake. */
export class SeedReceipt {
  private readonly path: string
  private readonly id: string
  private closed = false
  private files: string[] = []

  constructor(project: Destination) {
    this.path = join(project.home, '.alca-first-draft.json')
    this.id = project.id
  }

  /** @param draft - Already approved copy, with no source paths. */
  start(draft: FirstDraft) {
    writeFileSync(this.path, this.encode(draft, []), { flag: 'wx', mode: 0o600, flush: true })
  }

  private encode(draft: FirstDraft, files: string[]) {
    return JSON.stringify({ v: 1, id: this.id, draft, files })
  }

  /** @returns Untrusted copy for the same parser that checks new proposals. */
  read(): unknown {
    const info = lstatSync(this.path, { throwIfNoEntry: false })
    if (!info) return
    const invalid = () => Error('首稿交接记录不可用，请保留原项目。')
    if (!info.isFile() || info.nlink !== 1 || info.size > 256 * 1024) throw invalid()
    const data: unknown = JSON.parse(readFileSync(this.path, 'utf8'))
    if (!data || typeof data !== 'object' || !('v' in data) || data.v !== 1 || !('id' in data) || data.id !== this.id
      || !('draft' in data) || !('files' in data) || !Array.isArray(data.files) || data.files.length > 12
      || !data.files.every((file: unknown): file is string => typeof file === 'string' && /^MediaDesk-[a-f0-9-]{36}\.png$/.test(file))
      || new Set(data.files).size !== data.files.length) throw invalid()
    this.files = data.files
    return data.draft
  }

  /** @param index - Zero-based card position. @returns A previous local copy to verify against the rendered bytes. */
  previous(index: number) { return this.files[index] }

  /** @param draft - Validated first copy. @param index - Renderer slot. @param file - New local PNG name. */
  record(draft: FirstDraft, index: number, file: string) {
    if (this.closed) throw Error('首稿交接已经结束。')
    const files = this.files.slice()
    files[index] = file
    const tmp = this.path + '.' + randomUUID()
    writeFileSync(tmp, this.encode(draft, files), { flag: 'wx', mode: 0o600, flush: true })
    try { renameSync(tmp, this.path) }
    catch (error) { unlinkSync(tmp); throw error }
    this.files = files
  }

  /** A completed mount, including an explicit refusal, ends recovery. */
  finish() {
    if (this.closed) return
    this.closed = true
    unlinkSync(this.path)
  }
}
