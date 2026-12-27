/** PDF page selection runs in the packaged interpreter, without opening user paths. */
import { execFile } from 'node:child_process'
import { MediaError, requireMedia } from './studio-timeline.ts'

const script = String.raw`
import io, json, resource, sys
from pypdf import PdfReader, PdfWriter
resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
order = json.loads(sys.stdin.buffer.readline(16384))
reader = PdfReader(io.BytesIO(sys.stdin.buffer.read(12*1024*1024+1)), strict=True)
if reader.is_encrypted or '/AcroForm' in reader.root_object:
    raise ValueError("protected or interactive")
total = len(reader.pages)
if not 1 <= total <= 200:
    raise ValueError("page count")
if order is None:
    print(total)
else:
    writer = PdfWriter()
    for number, rotation in order:
        if not 1 <= number <= total:
            raise ValueError("missing page")
        page = writer.add_page(reader.pages[number-1], excluded_keys=['/Annots','/AA','/B'])
        if rotation: page.rotate(rotation)
    out = io.BytesIO()
    writer.write(out)
    if out.tell() > 12*1024*1024:
        raise ValueError("size")
    sys.stdout.buffer.write(out.getvalue())
`

function plan(pages: unknown) {
  requireMedia(Array.isArray(pages) && pages.length > 0 && pages.length <= 200, '请保留 1 到 200 页。')
  const used = new Set<number>()
  return pages.map((item: { number?: unknown; rotation?: unknown } | null) => {
    const number = item?.number
    const rotation = item?.rotation
    requireMedia(typeof number === 'number' && Number.isInteger(number) && number >= 1 && number <= 200 && !used.has(number)
      && typeof rotation === 'number' && [0, 90, 180, 270].includes(rotation), '请重新检查页码和方向。')
    used.add(number)
    return [number, rotation]
  })
}

/** @param python - Desktop-owned environment. @param data - Local PDF selected by the user.
 * @param countOnly - Read the page count without writing. @param pages - Requested order and clockwise rotation.
 * @returns An independent page count or a complete new PDF.
 */
export async function pdf(python: string | undefined, data: Buffer, countOnly: boolean, pages: unknown) {
  requireMedia(python && data.subarray(0, 5).toString() === '%PDF-', '请打开有效的 PDF 文档。')
  const input = JSON.stringify(countOnly ? null : plan(pages)) + '\n'
  const result = await new Promise<Buffer>((resolve, reject) => {
    const child = execFile(python, ['-I', '-B', '-c', script], {
      env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' }, encoding: 'buffer',
      maxBuffer: 12 * 1024 * 1024, timeout: 12000, killSignal: 'SIGKILL',
    }, (error, stdout) => {
      if (error) reject(new MediaError('无法处理这份 PDF。请检查页码，选择没有密码和表单的 PDF，最多 200 页、12 MiB。'))
      else resolve(stdout)
    })
    child.stdin?.on('error', () => { /* Reported by the exit callback. */ })
    child.stdin?.write(input)
    child.stdin?.end(data)
  })
  if (countOnly) {
    const count = Number(result.toString())
    requireMedia(Number.isInteger(count) && count >= 1 && count <= 200, '无法读取 PDF 页数。')
    return count
  }
  requireMedia(result.subarray(0, 5).toString() === '%PDF-', '未生成有效的 PDF 副本。')
  return result
}
