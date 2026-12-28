/** Reuse the same local canvas for editing, before/after comparison and PNG encoding. */
import type { Shape } from './studio-cuts.ts'

/** Non-destructive crop, tone and copy settings for one image. */
export type PictureEdit = {
  turns: number
  shape: Shape
  warm?: number
  light: number
  zoom: number
  x: number
  y: number
  contrast: number
  saturation: number
  title: string
  subtitle: string
  location: '顶部' | '中间' | '底部'
  style: '白字' | '深色'
  size: number
}
/** Initial framing without rotation or adjustments. */
export const original: PictureEdit = {
  turns: 0, shape: '原比例', light: 100, zoom: 1, x: 50, y: 50, contrast: 100, saturation: 100,
  title: '', subtitle: '', location: '底部', style: '白字', size: 100,
}

/** Current artwork with undo and redo stacks. */
export type PictureState = { current: PictureEdit; undo: PictureEdit[]; redo: PictureEdit[] }
/** Unedited picture with empty history. */
export const blankPicture: PictureState = { current: original, undo: [], redo: [] }

/**
 * Apply one edit or navigate the picture's revision history.
 * @param state - Bounded parameter history.
 * @param step - One author action.
 * @returns No decoded images in history.
 */
export function adjustPicture(state: PictureState, step: Partial<PictureEdit> | 'undo' | 'redo'): PictureState {
  const { current, undo, redo } = state
  if (step === 'undo') return undo[0] ? { current: undo[0], undo: undo.slice(1), redo: [current, ...redo] } : state
  if (step === 'redo') return redo[0] ? { current: redo[0], undo: [current, ...undo], redo: redo.slice(1) } : state
  return { current: { ...current, ...step }, undo: [current, ...undo].slice(0, 48), redo: [] }
}

/**
 * Constrain a framing control to its percentage range.
 * @param n - Percentage of available margins.
 * @returns Safe bounded crop coordinate.
 */
export const clamp = (n: number): number => Math.min(100, Math.max(0, Math.round(n)))

/**
 * Compute the output rectangle after rotation and framing.
 * @param image - Full source dimensions.
 * @param edit - Preview controls.
 * @returns Crop measured after rotation.
 */
export function crop(image: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>, edit: PictureEdit): { width: number; height: number; dx: number; dy: number } {
  const w = edit.turns % 2 ? image.naturalHeight : image.naturalWidth
  const h = edit.turns % 2 ? image.naturalWidth : image.naturalHeight
  const [x, y] = edit.shape === '原比例' ? [w, h] : edit.shape.split(':').map(Number)
  if (!x || !y) throw Error('请重新选择画幅。')
  const ratio = x / y
  const width = Math.max(1, Math.round(Math.min(w, h * ratio) / edit.zoom))
  const height = Math.max(1, Math.round(Math.min(h, w / ratio) / edit.zoom))
  return { width, height, dx: w - width, dy: h - height }
}

/**
 * Split lettering across measured lines at Unicode code point boundaries.
 * @param value - Plain text.
 * @param fits - Width measured using the selected font.
 * @returns All glyphs, wrapped without splitting surrogate pairs or silently truncating the content.
 */
export function wrap(value: string, fits: (text: string) => boolean): string[] {
  let line = ''
  const lines: string[] = []
  for (const char of value.trim()) {
    if (line && !fits(line + char)) { lines.push(line); line = '' }
    line += char
  }
  if (line) lines.push(line)
  return lines
}

function letter(context: CanvasRenderingContext2D, edit: PictureEdit) {
  if (!edit.title.trim() && !edit.subtitle.trim()) return
  const { width, height } = context.canvas
  const span = width * .86
  const font = (n: number, heavy: boolean) => (heavy ? '700 ' : '500 ') + String(n) + 'px "PingFang SC", system-ui, sans-serif'
  const split = (value: string, size: number, heavy: boolean) => {
    context.font = font(size, heavy)
    return wrap(value, line => context.measureText(line).width <= span)
  }
  let size = Math.min(width * .092, height * .14) * edit.size / 100
  let title: string[], sub: string[], block: number
  do {
    title = split(edit.title, size, true)
    sub = split(edit.subtitle, size * .52, false)
    block = size * (1.24 * title.length + .8 * sub.length)
    if (block <= height * .65) break
    size *= .88
  } while (size >= 6)
  if (size < 6 || block > height * .65) throw Error('文字在当前画幅放不下。请精简标题或减小字号。')
  const top = edit.location === '顶部' ? height * .085
    : edit.location === '中间' ? (height - block) / 2 : height * .915 - block
  const white = edit.style === '白字'
  const tint = white ? '9,20,36' : '255,252,244'
  const margin = height * .25
  const gradient = context.createLinearGradient(0, top - margin, 0, top + block + margin)
  const edge = margin / (block + 2 * margin)
  for (const pos of [0, edge, 1 - edge, 1]) gradient.addColorStop(pos,
    'rgba(' + tint + ',' + String(pos === 0 || pos === 1 ? 0 : white ? .62 : .8) + ')')
  context.fillStyle = gradient
  context.fillRect(0, 0, width, height)
  context.fillStyle = white ? '#ffffff' : '#182738'
  context.textBaseline = 'middle'
  let start = top
  for (const line of title) {
    context.font = font(size, true)
    context.fillText(line, width * .07, start + size * .62, span)
    start += size * 1.24
  }
  for (const line of sub) {
    context.font = font(size * .52, false)
    context.fillText(line, width * .07, start + size * .4, span)
    start += size * .8
  }
}

/**
 * Draw the edited image and cover text on the shared output canvas.
 * @param canvas - Same pixels used for preview and output.
 * @param image - Decoded original.
 * @param edit - Non-destructive framing and title controls.
 */
export function paint(canvas: HTMLCanvasElement, image: HTMLImageElement, edit: PictureEdit): void {
  const { width, height, dx, dy } = crop(image, edit)
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw Error('无法打开图片画布。')
  context.save()
  context.translate(width / 2 + (50 - clamp(edit.x)) * dx / 100, height / 2 + (50 - clamp(edit.y)) * dy / 100)
  context.rotate(edit.turns * Math.PI / 2)
  context.filter = 'brightness(' + String(edit.light) + '%) contrast(' + String(edit.contrast) + '%) saturate(' + String(edit.saturation) + '%)'
  context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2)
  context.restore()
  if (edit.warm) {
    context.save()
    context.globalCompositeOperation = 'source-atop'
    context.globalAlpha = Math.abs(edit.warm) / 200
    context.fillStyle = edit.warm > 0 ? 'rgb(255,160,48)' : 'rgb(48,156,255)'
    context.fillRect(0, 0, width, height)
    context.restore()
  }
  letter(context, edit)
}
