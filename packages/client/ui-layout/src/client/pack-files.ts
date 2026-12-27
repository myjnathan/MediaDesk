/** Only the local desktop unpacks ZIPs. Member paths are display labels, never disk paths. */
import { media, suffix } from './studio-media.ts'

const mime: Record<string,string> = {
  jpg: 'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp',
  md:'text/markdown', txt:'text/plain',
}
const collator = new Intl.Collator('zh-CN',{ numeric:true })
const cards = /(?:^|\/)cards\//i
const composite = /(?:总览|预览|拼图|合图|缩略图|overview|preview|contact[-_ ]?sheet|thumbnail)/i

/** @returns The files in natural page order, keeping the owner's original File identities. */
export function selectedPackImages(files: File[]): File[] {
  const images = files.filter(f => /\.(png|jpe?g|webp)$/i.test(f.name))
  const album = images.some(f => cards.test(f.name))
  return images.filter(f => (!album || cards.test(f.name)) && !composite.test(f.name.split('/').pop() ?? ''))
    .sort((a,b)=>collator.compare(a.name,b.name))
}

/** @returns Validated archive members in reading order, including optional text. */
export async function unpackStudioZip(file: File): Promise<File[]> {
  if (!file.size || file.size > 64 * 1024 * 1024) throw Error('请选择 64 MiB 以内的非空 ZIP 发布包。')
  const result = await media({ op:'unpack',bytes:new Uint8Array(await file.arrayBuffer()) })
  const { entries } = result as { entries?: { name:string;bytes:Uint8Array }[] }
  if (!entries?.length) throw Error('发布包为空，请核对后重新选择。')
  return entries.sort((a,b)=>Number(cards.test(b.name))-Number(cards.test(a.name)) || collator.compare(a.name,b.name))
    .map(entry=>new File([new Uint8Array(entry.bytes)],entry.name,{ type:mime[suffix(entry.name)] ?? '' }))
}
