type ResumeResult = {
  url: string
  name: string
  size: number
  modified: number
}

type AlcaEvent = {
  grant?: (file: File, scope: string) => Promise<string>
  resume?: (ref: Ticket) => Promise<ResumeResult>
}

export type Ticket = {
  ticket: string
  scope: string
}

type Item = {
  name: string
  size: number
  modified: number
  grant?: string
  media?: unknown
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function getEventApi(): AlcaEvent | undefined {
  return (window as Window & { alcaEvent?: AlcaEvent }).alcaEvent
}

export async function grant(file: File, scope: string): Promise<string | undefined> {
  try {
    const api = getEventApi()
    if (!api?.grant) {
      return undefined
    }
    const ticket = await api.grant(file, scope)
    return typeof ticket === 'string' ? ticket : undefined
  } catch {
    return undefined
  }
}

export async function resume(
  item: Item,
  scope: string,
): Promise<{ file: File | Ticket; url: string } | undefined> {
  try {
    const api = getEventApi()
    if (!api?.resume || !item.grant) {
      return undefined
    }
    const ref: Ticket = { ticket: item.grant, scope }
    const next = await api.resume(ref)
    if (
      next.name !== item.name ||
      next.size !== item.size ||
      next.modified !== item.modified ||
      !next.url.startsWith('/_event/') ||
      !UUID.test(next.url.slice('/_event/'.length))
    ) {
      return undefined
    }
    if (item.media) {
      return { file: ref, url: next.url }
    }
    const response = await fetch(next.url)
    if (!response.ok) {
      return undefined
    }
    const blob = await response.blob()
    if (blob.size !== item.size) {
      return undefined
    }
    const file = new File([blob], next.name, {
      type: blob.type,
      lastModified: next.modified,
    })
    return { file, url: next.url }
  } catch {
    return undefined
  }
}
