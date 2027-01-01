/** Match printed text to a specific local PNG before laying out a single replacement. */
import { photoTarget } from './media-adjustment.ts'
import { preparedCard, renderCard } from './render-card.ts'
import { media, readCopy } from './studio-media.ts'

const unavailable = '无法核实这页知识卡的原文和页码，原图未改。请核对封面是否缺失，或提供该页的完整原题和说明。'
const conflict = '这页找不到唯一对应的原文，原图未改。请核对页码和要替换的文字。'
const broken = '无法完成这页的排版或保存，原图未改。请检查字数和本机空间。'

/** Only these local, fixed messages can be returned to a tool on failure. */
export class CardFailure extends Error {
  constructor(message = broken) { super(message) }
}

const hint = /；原卡标题「([^「」\r\n]{1,24})」；原卡说明「([^「」\r\n]{1,120})」$/u
const prefix = new RegExp(
  String.raw`^(?:请|麻烦|帮我|直接|只|把|将|当前|右侧|的|\s)*(封面|首图|首页|首张|第\s*[一二三四五六七八九十两0-9]+\s*[张页])(?:图片|配图|图|卡片|知识卡)?`+
    String.raw`(?:中|里|上)?的?\s*(标题|说明|文字|字样)?(?:从|中的)?\s*[:：]?\s*`,'u')
const quoted = /^[“「"]([^“”「」"]{1,120})[”」"]\s*[，,]?\s*(?:修改|改|替换|换)(?:成|为)\s*[:：]?\s*[“「"]([^“”「」"]{1,120})[”」"](.*)$/u
const plain = /^([^“”「」"，,。！？!；;]{1,120}?)\s*[，,]?\s*(?:修改|改|替换|换)(?:成|为)\s*[:：]?\s*([^“”「」"，,。！？!；;]{1,120})(.*)$/u
const keep = /^(?:保留原(?:说明|标题|文案|排版|样式)|(?:不要|别|请勿)(?:改动?|修改|动)(?:其他|其它|其余)(?:页|图片|配图|页面)|(?:其余|其他页|其它页|其他|原说明|说明|标题|其余部分)(?:保持)?不变)$/u

/** @param input - One complete author instruction, optionally followed by untrusted old text.
 * @param index - Current zero-based slot. @returns A single replacement or no matching command. */
export function cardRequest(input:string,index:number) {
  const source = hint.exec(input)
  const target = prefix.exec(input)
  if (!target) return
  const [,page,field] = target
  const text = input.replace(hint,'').slice(target[0].length)
  const literal = quoted.exec(text)
  const match = literal ?? plain.exec(text)
  if (!match) return
  const [,before,after,tail] = match
  const from = before?.trim()
  const to = after?.trim()
  if (!literal && /不要|别改|取消|撤回|删掉|删除|移除|(?:改|换)(?:成|为)/u.test(after ?? '')) throw new CardFailure(conflict)
  const expected = page?.startsWith('第') ? photoTarget(page,-1).index : 0
  if (index !== expected || !from || !to || from === to ||
      tail?.split(/[，,。！!；;]/u).some(part => part.trim() && !keep.test(part.trim()))) throw new CardFailure(conflict)
  const preserveTitle = /保留原标题|标题(?:保持)?不变/u.test(tail ?? '')
  const preserveBody = /保留原说明|说明(?:保持)?不变/u.test(tail ?? '')
  return { from,to, title:field !== '说明' && !preserveTitle, body:field !== '标题' && !preserveBody,
    source:source && source.slice(1,3).join('\n') }
}

async function key(bytes:ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256',bytes)
  return 'alca.card.v1:'+Array.from(new Uint8Array(hash),v => v.toString(16).padStart(2,'0')).join('')
}

/** @param file - Accepted card file. Ordinary imports and abandoned previews register no text. */
export async function rememberCard(file:File) {
  const card = preparedCard(file)
  if (!card) return
  try {
    localStorage.setItem(await key(await file.arrayBuffer()),JSON.stringify(card))
  } catch { throw new CardFailure() }
}

const valid = (text:string) => /^[^\r\n\0]{1,24}\n[^\r\n\0]{1,120}$/u.test(text) && text.split('\n').every(line => line.trim())
function stored(raw:string | null,index:number,count:number) {
  if (raw === null) return
  if (raw.length > 2048) throw new CardFailure(unavailable)
  const card:unknown = JSON.parse(raw)
  if (!card || typeof card !== 'object' || !('index' in card) || card.index !== index ||
      !('count' in card) || card.count !== count || !('text' in card) || typeof card.text !== 'string' ||
      !valid(card.text)) throw new CardFailure(unavailable)
  return card.text
}

type Change = NonNullable<ReturnType<typeof cardRequest>>
function edited(text:string,change:Change) {
  const { from,to } = change
  const lines = text.split('\n')
  const matches = lines.map((line,i) => (i === 0 ? change.title : change.body) && line.includes(from))
  const position = matches.indexOf(true)
  const line = lines[position]
  if (!line || matches.lastIndexOf(true) !== position || line.indexOf(from) !== line.lastIndexOf(from)) {
    throw new CardFailure(conflict)
  }
  lines[position] = line.replace(from,() => to)
  const next = lines.join('\n')
  if (!valid(next)) throw new CardFailure()
  return next
}

/** @param original - Loaded, unadjusted PNG. @param change - A parsed text replacement.
 * @param index - Page position. @param count - Exact set size.
 * @returns A fresh, verified PNG reference. The caller still owns the final draft comparison and write. */
export async function rewriteCard(original:File,change:Change,index:number,count:number) {
  if (original.size > 8*1024*1024) throw new CardFailure(unavailable)
  const before = await key(await original.arrayBuffer())
  const text = stored(localStorage.getItem(before),index,count) ?? change.source
  if (!text || !valid(text)) throw new CardFailure(unavailable)
  // The desktop stores the exact canvas PNG, including the printed page number and progress bar.
  const reference = await renderCard(text,index,count)
  if (await key(await reference.arrayBuffer()) !== before) throw new CardFailure(unavailable)
  const image = await renderCard(edited(text,change),index,count)
  const bytes = new Uint8Array(await image.arrayBuffer())
  const after = await key(bytes.buffer)
  if (after === before || await key(await (await readCopy(original.name)).arrayBuffer()) !== before) {
    throw new CardFailure(conflict)
  }
  const { file } = await media({ op:'image',bytes })
  if (!file || !/^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.png$/.test(file) ||
      file === original.name || await key(await (await readCopy(file)).arrayBuffer()) !== after) throw new CardFailure()
  await rememberCard(image)
  return file
}

/** Require exact local source, printed page and set size before offering recovery. */
export async function originalCover(name:string,count:number) {
  const original = await readCopy(name)
  if (original.size > 8*1024*1024) throw new CardFailure(unavailable)
  const hash = await key(await original.arrayBuffer())
  const text = stored(localStorage.getItem(hash),0,count)
  if (!text || hash !== await key(await (await renderCard(text,0,count)).arrayBuffer())) {
    throw new CardFailure(unavailable)
  }
  return { original,hash,title:text.split('\n')[0]??'' }
}

export const batchFile = /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.png$/u
type SnapshotFile={ name:string;hash:string }
async function cardHash(name:string) {
  const file=await readCopy(name)
  if(!file.size||file.size>8*1024*1024)throw new CardFailure(unavailable)
  return key(await file.arrayBuffer())
}

/** Capture the exact manual group before offering a conflicting set for adoption.
 * @param files - Current page order, never paths from the agent.
 * @param guard - Stop if the active owner changes.
 * @returns A reversible snapshot of the manual images.
 */
export async function snapshotCards(files:string[],guard:()=>void) {
  if(!files.length||files.length>12||!files.every(name=>batchFile.test(name)))throw new CardFailure(unavailable)
  const rows:SnapshotFile[]=[]
  for(const name of files){
    guard()
    rows.push({ name,hash:await cardHash(name) })
  }
  guard()
  return rows
}

export async function verifyCards(rows:SnapshotFile[],guard:()=>void) {
  for(const v of rows) {
    guard()
    if(await cardHash(v.name)!==v.hash)throw new CardFailure(conflict)
  }
  guard()
}

/** A failed source comparison requires the author to supply every page together. */
export class MissingCardSet extends CardFailure {
  constructor(count:number) {
    super('无法核实全部原文，原稿已保留。请提供完整新卡，首行写“整组替换为'+String(count)+'张知识卡”，随后每行写“标题｜说明”')
  }
}
/** Read only the normalized set instruction sent by the studio host.
 * @param value - IPC instruction.
 * @returns The exact set size and optional author-supplied pages.
 */
export function cardSet(value:unknown) {
  if(typeof value!=='string'||value.length>4096)return
  const [head,...rows]=value.split('\n')
  const match=/^整组重排替换([2-9]|1[0-2])张知识卡$/u.exec(head??'')
  if(!match)return
  const count=Number(match[1])
  const cards=rows.map(row=>row.split(/[｜|]/u).map(part=>part.trim()).join('\n'))
  if(cards.length&&(cards.length!==count||!cards.every(valid)))throw new MissingCardSet(count)
  return { count,cards }
}

type CardSet=NonNullable<ReturnType<typeof cardSet>>
/** Stage and read back every PNG without changing the draft.
 * @param files - Ordered media in the current editor.
 * @param page - One-based page to omit, or zero for a full replacement.
 * @param guard - Reject a stale or cancelled transaction.
 * @param progress - Report each staged image.
 * @param set - Full-set request. Without it exactly one page is removed.
 * @returns Verified references for a single write and its inverse.
 */
export async function reprint(files:string[],page:number,guard:()=>void,progress:(n:number)=>void,set?:CardSet) {
  const count=files.length
  const supplied=set?.cards.length??0
  if(set&&!supplied&&set.count!==count)throw new MissingCardSet(set.count)
  const invalidPage=set?page!==0:count<2||page<1||page>count
  if(count<1||count>12||invalidPage||!Number.isInteger(page)||new Set(files).size!==count||
      !files.every(f=>batchFile.test(f)))throw new CardFailure(unavailable)
  const prior:SnapshotFile[]=[],next:SnapshotFile[]=[],texts:string[]=[]
  for(const [index,name] of files.entries()){
    guard()
    const hash=await cardHash(name)
    prior.push({ name,hash })
    if(supplied)continue
    try {
      const text=stored(localStorage.getItem(hash),index,count)
      if(!text||await key(await(await renderCard(text,index,count)).arrayBuffer())!==hash)throw new CardFailure(unavailable)
      if(index!==page-1)texts.push(text)
    } catch (error) {
      if(set)throw new MissingCardSet(count)
      throw error
    }
  }
  if(set&&supplied)texts.push(...set.cards)
  if(set&&texts.length!==set.count)throw new MissingCardSet(set.count)
  const used=new Set(files)
  for(const [index,text] of texts.entries()){
    guard()
    const image=await renderCard(text,index,texts.length)
    const bytes=new Uint8Array(await image.arrayBuffer())
    const hash=await key(bytes.buffer)
    guard()
    const { file:name }=await media({ op:'image',bytes })
    if(!name||!batchFile.test(name)||used.has(name))throw new CardFailure()
    used.add(name)
    await rememberCard(image)
    next.push({ name,hash })
    guard()
    progress(index+1)
  }
  await verifyCards([...prior,...next],guard)
  return { prior,next }
}

export { key as cardDigest }

/** Compare a withdrawn quote to the local card sources matching this exact draft.
 * @param files - Ordered media in the visible editor.
 * @param quote - Author-supplied text, never a path or command.
 * @param signal - Stop reading on navigation or replacement.
 * @returns One-based page numbers, distinguishing unknown images from no literal match.
 */
export async function citationPages(files: readonly string[], quote: string, signal?: AbortSignal) {
  const matches: number[] = []
  const unknown: number[] = []
  for (const [index, name] of files.entries()) {
    signal?.throwIfAborted()
    try {
      const text = batchFile.test(name) && stored(localStorage.getItem(await cardHash(name)), index, files.length)
      if (!text) unknown.push(index + 1)
      else if (quote.trim() && text.includes(quote.trim())) matches.push(index + 1)
    } catch { unknown.push(index + 1) }
  }
  return { matches, unknown }
}
