export type Identity = {
  binding?: string
  grant?: string
  name: string
  size: number
  modified: number
}

const MAX_SCOPES = 8
const MAX_FILES = 128
const MAX_CONCURRENCY = 4

type Candidate = {
  id: string
  file: File
}

const cache = new Map<string, Map<string, File>>()

export function linkId(s: Identity): string {
  return JSON.stringify([s.name, s.size, s.modified, s.binding ?? s.grant])
}

function fileId(file: File): string {
  return linkId({ name: file.name, size: file.size, modified: file.lastModified })
}

function touch(scope: string): Map<string, File> | undefined {
  const entry = cache.get(scope)
  if (entry === undefined) {
    return undefined
  }
  cache.delete(scope)
  cache.set(scope, entry)
  return entry
}

export function remember(scope: string, files: File[], bindings?: Map<File, string>): void {
  const entry = new Map<string, File>()
  for (const file of files) {
    const id = bindings?.get(file) ?? fileId(file)
    if (entry.has(id) || entry.size < MAX_FILES) {
      entry.set(id, file)
    }
  }
  cache.delete(scope)
  cache.set(scope, entry)
  while (cache.size > MAX_SCOPES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) {
      break
    }
    cache.delete(oldest)
  }
}

export async function recover(scope: string, sources: Identity[]): Promise<Map<string, File>> {
  const result = new Map<string, File>()
  const entry = touch(scope)
  if (entry === undefined) {
    return result
  }
  const candidates: Candidate[] = []
  const seen = new Set<string>()
  for (const source of sources) {
    const id = linkId(source)
    if (seen.has(id)) {
      continue
    }
    seen.add(id)
    const file = entry.get(id)
    if (file === undefined) {
      continue
    }
    if (file.name !== source.name || file.size !== source.size || file.lastModified !== source.modified) {
      continue
    }
    candidates.push({ id, file })
  }
  if (candidates.length === 0) {
    return result
  }
  let next = 0
  const worker = async (): Promise<void> => {
    while (true) {
      const current = next
      next += 1
      if (current >= candidates.length) {
        return
      }
      const candidate = candidates[current]
      if (candidate === undefined) {
        return
      }
      try {
        const buffer = await candidate.file.slice(0, 1).arrayBuffer()
        if (buffer.byteLength === 1) {
          result.set(candidate.id, candidate.file)
        }
      } catch {
        // Missing or unreadable files are skipped individually.
      }
    }
  }
  const workers: Array<Promise<void>> = []
  const workerCount = Math.min(MAX_CONCURRENCY, candidates.length)
  for (let i = 0; i < workerCount; i += 1) {
    workers.push(worker())
  }
  await Promise.all(workers)
  return result
}
