/** Text-only layout. Neither markup, remote fonts nor executable drawing commands are accepted. */
import { png } from './studio-media.ts'

type Card = { text:string; index:number; count:number }
const prepared = new WeakMap<File,Card>()

/** @param file - Locally rendered preview. @returns The source for this exact render, if any. */
export function preparedCard(file:File) { return prepared.get(file) }

const family = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif'
const number = (n: number) => String(n).padStart(2, '0')
const glyphs = new Intl.Segmenter('zh', { granularity: 'grapheme' })

function lines(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const rows: string[] = []
  let row = ''
  for (const { segment } of glyphs.segment(text)) {
    if (row && ctx.measureText(row + segment).width > width) {
      // Avoid stranding Chinese closing punctuation at the start of a line.
      const previous = [...glyphs.segment(row)].at(-1)?.segment ?? ''
      const carry = /[，。！、：？；”）】》,.!?:]/u.test(segment) || /[“（【《]/u.test(previous) ? previous : ''
      rows.push(row.slice(0, row.length - carry.length).trim())
      row = carry
    }
    row += segment
  }
  if (row.trim()) rows.push(row.trim())
  return rows
}

/** Fit one block to the card, retaining the complete input.
 * @param ctx - Canvas text metrics for the selected local font.
 * @param value - A title or description.
 * @param heading - Whether to apply title typography.
 * @returns Rows and metrics for the final draw.
 */
export function cardLayout(ctx: CanvasRenderingContext2D, value: string, heading: boolean) {
  const max = heading ? 400 : 612
  for (let size = heading ? 112 : 56; size >= (heading ? 64 : 34); size -= 2) {
    ctx.font = (heading ? '700 ' : '500 ') + String(size) + 'px ' + family
    const step = Math.ceil(size * (heading ? 1.2 : 1.54))
    const rows = lines(ctx, value, 864)
    if (rows.length * step > max || rows.some(row => ctx.measureText(row).width > 870)) continue
    // Balance the last line of both headings and Chinese body text.
    if (rows.length > 1) {
      for (let width = 840; width >= 420; width -= 24) {
        const attempt = lines(ctx, value, width)
        if (attempt.length !== rows.length) break
        if (ctx.measureText(attempt.at(-1) ?? '').width > ctx.measureText(rows.at(-1) ?? '').width) {
          rows.splice(0, rows.length, ...attempt)
        }
      }
    }
    return { rows, step, font: ctx.font }
  }
  throw Error('文字放不下，请缩短这页的标题或说明后重试。')
}

/** Render one ordered 3:4 knowledge card locally. Nothing is saved before approval.
 * @param value - Approved shape of title, line break and explanation.
 * @param index - Zero-based position in this set.
 * @param count - Number of pages in this set.
 * @returns A PNG that follows the ordinary image review and save path.
 */
export async function renderCard(value: string, index: number, count: number): Promise<File> {
  const [title, explanation] = value.split('\n').map(line => line.trim())
  if (!title || !explanation) throw Error('请补齐这张卡片的标题和说明。')
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1440
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('暂时无法排版图片。')
    const ink = '#112f41'
    const paper = '#fcf8ee'
    const dark = index === 0
    const accent = dark ? '#ff956d' : '#be492e'
    const foreground = dark ? paper : ink
    ctx.fillStyle = dark ? ink : paper
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = foreground
    ctx.textBaseline = 'top'
    ctx.font = '600 38px ' + family
    ctx.fillText(number(index + 1) + '  /  ' + number(count), 108, 96)
    const heading = cardLayout(ctx, title, true)
    const body = cardLayout(ctx, explanation, false)
    const height = heading.step * heading.rows.length + body.step * body.rows.length + 110
    let y = Math.max(210, 720 - height / 2)
    ctx.font = heading.font
    for (const row of heading.rows) { ctx.fillText(row, 108, y); y += heading.step }
    ctx.fillStyle = accent
    ctx.fillRect(110, y + 36, 114, 10)
    y += 110
    ctx.fillStyle = foreground
    ctx.font = body.font
    for (const row of body.rows) { ctx.fillText(row, 108, y); y += body.step }
    ctx.fillStyle = dark ? '#335464' : '#e6ded2'
    ctx.fillRect(108, 1330, 864, 8)
    ctx.fillStyle = accent
    ctx.fillRect(108, 1330, Math.round(864 * (index + 1) / count), 8)
    // Offset arcs form a small, non-branded page ornament.
    for (let ring = 0; ring < 3; ring++) {
      ctx.lineWidth = 6
      ctx.strokeStyle = ring === 1 ? accent : foreground
      ctx.beginPath()
      ctx.arc(876 + 26 * ring, 117, 35, -Math.PI * 0.7, Math.PI * 0.7)
      ctx.stroke()
    }
    const file = new File([await cardPng(canvas)], '图文卡片-' + number(index + 1) + '.png', { type: 'image/png' })
    prepared.set(file,{ text:title+'\n'+explanation,index,count })
    return file
  } finally {
    canvas.width = canvas.height = 0
  }
}

// Only our fixed 1080 × 1440 text cards use this path. Chrome can defer toBlob
// to its idle queue by a second per page during continuous interaction.
async function cardPng(canvas:HTMLCanvasElement) {
  if(canvas.width!==1080 || canvas.height!==1440 || typeof canvas.toDataURL!=='function')return png(canvas)
  const scheduler=(globalThis as { scheduler?:{ yield?:()=>Promise<void> } }).scheduler
  if(scheduler?.yield)await scheduler.yield()
  else await new Promise<void>(resolve=>setTimeout(resolve,0))
  const prefix='data:image/png;base64,'
  const url=canvas.toDataURL('image/png')
  if(!url.startsWith(prefix))throw Error('没有生成可用的知识卡图片。')
  const data=atob(url.slice(prefix.length))
  if(!data.length)throw Error('知识卡图片为空。')
  const bytes=new Uint8Array(data.length)
  for(let i=0;i<data.length;i++)bytes[i]=data.charCodeAt(i)
  return bytes
}
