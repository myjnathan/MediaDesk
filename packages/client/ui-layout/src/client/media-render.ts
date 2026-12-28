/** Materialize only after adoption. An encoder failure never resolves to the original reference. */
import { original, paint } from './studio-picture.ts'
import { decodeMedia, media, png, readCopy, type Asset } from './studio-media.ts'
import { bounds, neutral, validAdjustment, validRange, type Adjustment, type PhotoEdit, type Range } from './media-adjustment.ts'

/** @param canvas - Preview or delivery canvas. @param image - Loaded source. @param edit - Visible adjustments. */
export function drawPhoto(canvas:HTMLCanvasElement, image:HTMLImageElement, edit:PhotoEdit) {
  const { light, warm, saturation, zoom } = edit.grade
  paint(canvas, image, { ...original, light:100 + light, warm, saturation:100 + saturation,
    zoom:zoom / 100, shape:edit.shape, title:edit.title })
}

/** @param source - Decoded original. @param edit - User-approved preview.
 * @param range - Selection at adoption. @returns A verified link between the source and rendered bytes. */
export async function renderAdjustment(source:Asset, edit:Adjustment, range?:Range) {
  const originalBytes = new Uint8Array(await source.file.arrayBuffer())
  const bytes = new Uint8Array(await (await readCopy(source.file.name)).arrayBuffer())
  if (originalBytes.length !== bytes.length || !originalBytes.every((value,i) => bytes[i] === value)) {
    throw Error('素材已变化，请重新打开后再改')
  }
  let file: string | undefined
  if (edit.kind === 'picture' && source.kind === 'picture') {
    const canvas = document.createElement('canvas')
    drawPhoto(canvas,source.image,edit)
    file = (await media({ op:'image', bytes:await png(canvas) })).file
  } else if (edit.kind === 'movie' && source.kind === 'movie') {
    const cuts = edit.cuts.map(({ grade,...cut }) => {
      if (JSON.stringify(grade) === JSON.stringify(neutral)) return cut
      return { ...cut, grade }
    })
    file = (await media({ op:'clip', bytes, cuts, mute:cuts.every(cut => cut.muted) })).file
  }
  const ext = edit.kind === 'picture' ? '.png' : '.mp4'
  if (!file || file === source.file.name || !owned.test(file) || !file.endsWith(ext)) {
    throw Error('没有收到可用的副本，未改动暂存稿')
  }
  const output = await readCopy(file)
  if (!output.size) throw Error('未能读取成品副本')
  const record = { file,source:source.file.name,edit,...(range && { range }),
    originalHash:await digest(originalBytes),outputHash:await digest(await output.arrayBuffer()) }
  const saved = { ...record,checksum:await checksum(record) }
  if (!validRecord(saved,file)) throw Error('无法保存编辑记录，请检查选段和素材')
  return saved
}

const owned = /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(png|mp4)$/
const sample = /^Sample-(zh-[0-4]|en-[0-3])\.jpg$/
const key = (file:string) => 'alca.media-edit.v1:' + file
async function digest(bytes:ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2,'0')).join('')
}
function checksum(record:object) {
  return digest(new TextEncoder().encode(JSON.stringify(record)))
}

type Snapshot = {
  source:string
  file:string
  edit:Adjustment
  range?:Range
  originalHash:string
  outputHash:string
  checksum:string
}
function validRecord(value:unknown,file:string):value is Snapshot {
  if (!value || typeof value !== 'object' || !owned.test(file)) return false
  const record = value as Record<string,unknown>
  const { source,edit,range } = record
  if (record.file !== file || typeof source !== 'string' || source === file
    || !(owned.test(source) || sample.test(source)) || !validAdjustment(edit)
    || ![record.originalHash,record.outputHash,record.checksum].every(x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x))) return false
  if (edit.kind === 'picture') return !range && file.endsWith('.png') && !source.endsWith('.mp4')
  return file.endsWith('.mp4') && source.endsWith('.mp4') && validRange(range,bounds(edit))
}

/** @param file - Immutable output basename. @returns A validated record, or no record for a legacy asset. */
export function readAdjustment(file:string):Snapshot | undefined {
  if (!owned.test(file)) return
  try {
    const raw = localStorage.getItem(key(file))
    if (raw === null) return
    if (raw.length > 16384) throw Error()
    const value:unknown = JSON.parse(raw)
    if (validRecord(value,file)) return value
  } catch { /* Leave unrecognized storage untouched. */ }
  throw Error('编辑记录损坏或不可读，已暂停编辑。请从资料重新导入原件')
}

/** @param record - A verified render. Persist before allowing a draft to reference it. */
export function saveAdjustment(record:Snapshot) {
  try {
    const id = key(record.file)
    if (localStorage.getItem(id) !== null) throw Error()
    localStorage.setItem(id,JSON.stringify(record))
  } catch { throw Error('无法保存副本的编辑记录，暂存稿未更改。请检查本机空间') }
}

/** @param saved - Structurally checked local metadata. @returns The exact original, never a re-encoded fallback. */
export async function restoreSource(saved:Snapshot) {
  const { checksum:expected,...record } = saved
  if (await checksum(record) !== expected) throw Error('编辑记录已变化，已暂停编辑。请重新导入原件')
  try {
    const output = await readCopy(record.file)
    if (await digest(await output.arrayBuffer()) !== record.outputHash) throw Error()
  } catch { throw Error('副本已变化或不可读，已暂停编辑。请检查资料中的副本') }
  try {
    const source = await readCopy(record.source)
    if (await digest(await source.arrayBuffer()) !== record.originalHash) throw Error()
    return source
  } catch { throw Error('原件已变化或丢失，已暂停编辑。请恢复原件后重新加载') }
}

/** @param file - A local file explicitly chosen by the author.
 * @param existing - A previously exported MP4 owned by this project, when available.
 * @returns An independently addressable clip for a new draft. */
export async function movieCopy(file:File, existing?:string) {
  let reference = existing
  if (!reference) {
    const source = await decodeMedia(file)
    try {
      if (source.kind !== 'movie') throw Error('请选择 MP4、M4V 或 MOV 视频')
      reference = (await media({ op:'clip', start:0, end:source.duration, mute:false,
        bytes:new Uint8Array(await file.arrayBuffer()) })).file
    } finally { URL.revokeObjectURL(source.url) }
  }
  if (!reference || !/^MediaDesk-[a-f0-9-]{36}\.mp4$/.test(reference) || !(await readCopy(reference)).size) {
    throw Error('没有收到可读取的视频副本，请重新导入')
  }
  return reference
}
