/** Read and verify every exported PDF independently of the viewer. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { processMedia } from '../src/studio-media.ts'

const python = fileURLToPath(new URL('../.desktop-build/targets/mac-arm64/runtime/primary-runtime/dependencies/python/bin/python3', import.meta.url))
function sample(count = 3, protectedFile = false) {
  return execFileSync(python, ['-I', '-B', '-c', [
    'import sys, io', 'from pypdf import PdfWriter', 'w = PdfWriter()',
    'for i in range(int(sys.argv[1])): w.add_blank_page(240+10*i, 480)',
    'if sys.argv[2] == "true": w.encrypt("fixture")',
    'b = io.BytesIO()', 'w.write(b)', 'sys.stdout.buffer.write(b.getvalue())',
  ].join('\n'), String(count), String(protectedFile)])
}
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'studio-pdf-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const bytes = sample()
  return { bytes, root, run: req => processMedia({ op: 'pdf', bytes, ...req }, root, python) }
}
test('PDF preview count, ordered rotation and extraction create a separate, reopenable file', async t => {
  const { run, bytes, root } = await setup(t)
  const before = Buffer.from(bytes)
  const info = await run({ op: 'pdfInfo' })
  assert(info.ok, info.error)
  assert.equal(info.count, 3)
  const out = await run({ pages: [{ number: 3, rotation: 90 }, { number: 1, rotation: 270 }] })
  assert(out.ok, out.error)
  const next = await readFile(join(root, out.file))
  assert.deepEqual(before, bytes)
  assert.equal((await run({ op: 'pdfInfo', bytes: next })).count, 2)
  assert.deepEqual((await run({ op: 'read', file: out.file })).bytes, next)
  const values = execFileSync(python, ['-I', '-B', '-c', [
    'import sys, io, json', 'from pypdf import PdfReader', 'r=PdfReader(io.BytesIO(sys.stdin.buffer.read()))',
    'print(json.dumps([[int(p.mediabox.width), p.rotation] for p in r.pages]))',
  ].join('\n')], { input: next })
  assert.deepEqual(JSON.parse(values), [[260, 90], [240, 270]])
})
test('rejects duplicate, empty, out-of-bounds, encrypted and oversized PDFs', async t => {
  const { run, root } = await setup(t)
  const page = { number: 1, rotation: 90 }
  for (const pages of [[], [page, page], [{ ...page, number: 4 }], [{ ...page, rotation: 45 }], [null]]) {
    assert.equal((await run({ pages })).ok, false)
  }
  for (const bytes of [sample(1, true), sample(201), Buffer.from('invalid')]) assert(!(await run({ op: 'pdfInfo', bytes })).ok)
  assert.deepEqual(await readdir(root), [])
})
