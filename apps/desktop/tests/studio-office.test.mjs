/** Offline Office fixture tests run against the prepared local runtime. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { processMedia } from '../src/studio-media.ts'

const python = fileURLToPath(new URL('../.desktop-build/targets/mac-arm64/runtime/primary-runtime/dependencies/python/bin/python3', import.meta.url))
const image = fileURLToPath(new URL('../../../packages/client/ui-layout/src/client/assets/landscape-1.jpg', import.meta.url))
const fixture = String.raw`
from docx import Document
from docx.shared import Inches
from pptx import Presentation
from openpyxl import Workbook
import sys,io
fmt, image = sys.argv[1:]
if fmt == 'docx':
    d = Document()
    d.add_heading('留一片空白', 1)
    d.add_paragraph('写下你看到了什么。')
    d.add_picture(image, width=Inches(2))
    d.add_table(rows=1,cols=1).cell(0,0).text = '小红书'
if fmt == 'pptx':
    d = Presentation()
    for i in range(2):
        slide = d.slides.add_slide(d.slide_layouts[0])
        slide.shapes.title.text = ['留一片空白', '下一页'][i]
        slide.shapes.add_picture(image, 0, 0, width=1000000)
if fmt == 'xlsx':
    d = Workbook()
    sheet = d.active
    sheet.title = '选题库'
    sheet.append(['留一片空白', 2, '=B1*3'])
    d.create_sheet('内部记录')['A1'] = '隐私'
    d['内部记录'].sheet_state = 'hidden'
out = io.BytesIO()
d.save(out)
sys.stdout.buffer.write(out.getvalue())
`
async function prepare(t, format) {
  const root = await mkdtemp(join(tmpdir(), 'studio-office-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const bytes = execFileSync(python, ['-I', '-B', '-c', fixture, format, image])
  const run = opts => processMedia({ op: 'outline', format, bytes, ...opts }, root, python)
  return { root, bytes, run }
}
for (const format of ['docx', 'pptx', 'xlsx']) {
  test(format + ' round-trips a targeted change while preserving unrelated parts', async t => {
    const { root, bytes, run } = await prepare(t, format)
    const original = Buffer.from(bytes)
    const result = await run()
    assert(result.ok, result.error)
    assert.equal(result.rows[0].text, '留一片空白')
    assert(!result.rows.some(row => row.text === '隐私'))
    if (format === 'xlsx') {
      assert.match(result.rows[0].section, /选题库/)
      assert.equal(result.rows[2].locked, true)
      assert.equal((await run({ op: 'office', edits: [{ index: 2, before: '=B1*3', text: 'new' }] })).ok, false)
    }
    for (const change of [{ before: 'stale' }, { index: 5e7 }, { text: 'x'.repeat(50000) }]) {
      assert.equal((await run({ op: 'office', edits: [{ index: 0, before: '留一片空白', text: 'new', ...change }] })).ok, false)
    }
    assert.deepEqual(await readdir(root), [])
    const replacement = format === 'xlsx' ? '=SUM(1,2)' : '听，远处的风'
    const saved = await run({ op: 'office', edits: [{ index: 0, before: '留一片空白', text: replacement }] })
    assert(saved.ok, saved.error)
    const next = await readFile(join(root, saved.file))
    assert.deepEqual(bytes, original)
    assert.equal((await run({ bytes: next })).rows[0].text, replacement)
    execFileSync(python, ['-I', '-B', '-c', String.raw`
from docx import Document
from pptx import Presentation
from openpyxl import load_workbook
import io, sys
data = io.BytesIO(sys.stdin.buffer.read())
fmt, expected = sys.argv[1:]
if fmt == 'docx':
    d = Document(data)
    assert d.paragraphs[0].text == expected and d.paragraphs[0].style.name == 'Heading 1'
    assert d.tables[0].cell(0,0).text == '小红书' and len(d.inline_shapes) == 1
if fmt == 'pptx':
    d = Presentation(data)
    assert d.slides[0].shapes.title.text == expected
    assert d.slides[1].shapes.title.text == '下一页' and d.slides[0].shapes[-1].image.size[0] > 0
if fmt == 'xlsx':
    d = load_workbook(data)
    assert d.active['A1'].value == expected and d.active['A1'].data_type == 's'
    assert d.active['C1'].value == '=B1*3' and d['内部记录']['A1'].value == '隐私'
`, format, replacement], { input: next })
  })
}
test('rejects malformed packages and refuses substitutions for the bundled interpreter', async t => {
  const { root, bytes, run } = await prepare(t, 'docx')
  for (const req of [{ format: 'pptx' }, { bytes: bytes.subarray(0, 40) }, { format: 'docm' }]) assert(!(await run(req)).ok)
  assert.equal((await processMedia({ op: 'outline', format: 'docx', bytes, python }, root)).ok, false)
  assert.deepEqual(await readdir(root), [])
})

test('refuses packages with too many parts or an unsupported embedded object before exporting', async t => {
  const { run, root, bytes } = await prepare(t, 'docx')
  for (const extra of ['many', 'embedded']) {
    const invalid = execFileSync(python, ['-I', '-B', '-c', [
      'import sys,zipfile,io', 'data=io.BytesIO(sys.stdin.buffer.read())',
      'with zipfile.ZipFile(data, "a") as z:',
      extra === 'many' ? '    for i in range(2048): z.writestr("fragment"+str(i), b"")' : '    z.writestr("word/embeddings/data.bin", b"")',
      'sys.stdout.buffer.write(data.getvalue())',
    ].join('\n')], { input: bytes })
    assert.equal((await run({ bytes: invalid, op: 'office', edits: [] })).ok, false)
  }
  assert.deepEqual(await readdir(root), [])
})
