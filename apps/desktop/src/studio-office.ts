/** Bounded OOXML text edits. Package members never become filesystem paths. */
import { execFile } from 'node:child_process'
import { MediaError, requireMedia } from './studio-timeline.ts'

export type OfficeRow = { section: string; label: string; text: string; locked: boolean }
type Change = { index: number; before: string; text: string }

// Run the same fixed program with the preview's private Python on every edit. User
// data enters through stdin only. Non-edited members retain their exact content.
const program = String.raw`
import sys, json, io, zipfile, re, posixpath, resource
from lxml import etree as xml

resource.setrlimit(resource.RLIMIT_CPU, (8, 8))
MiB = 1024 * 1024
def check(ok):
    if not ok:
        raise ValueError("Unsupported document")

meta = json.loads(sys.stdin.buffer.readline(5*MiB))
fmt, edits = meta['format'], meta['edits']
parts = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read(12*MiB+1)))
infos = parts.infolist()
names = set(parts.namelist())
check(len(infos) == len(names) and len(names) <= 2048)
check(sum(item.file_size for item in infos) <= 48*MiB)
for item in infos:
    name = item.filename.lower()
    check(not item.flag_bits & 1 and not name.startswith('/') and '\\' not in name and '..' not in name.split('/'))
    check(not any(x in name for x in ['activex/', 'embeddings/', 'vbaproject', '_xmlsignatures/', 'macrosheets/']))
check(b'macroenabled' not in parts.read('[Content_Types].xml').lower())

def parse(path):
    check(parts.getinfo(path).file_size <= 8*MiB)
    root = xml.fromstring(parts.read(path), xml.XMLParser(no_network=True, resolve_entities=False, load_dtd=False))
    check(not root.getroottree().docinfo.doctype)
    return root

common = 'http://schemas.openxmlformats.org/'
w = '{'+common+'wordprocessingml/2006/main}'
a = '{'+common+'drawingml/2006/main}'
x = '{'+common+'spreadsheetml/2006/main}'
p = '{'+common+'presentationml/2006/main}'
rid = '{'+common+'officeDocument/2006/relationships}id'
space = '{http://www.w3.org/XML/1998/namespace}space'
rows = []
changed = {}
pending = {} if edits is None else {e['index']:e for e in edits}
check(edits is None or len(pending) == len(edits))
total = 0

def row(section, label, value, locked):
    global total
    total += len(value)
    check(len(rows) < 5000 and total <= 600000 and len(section) <= 160 and len(label) <= 50 and len(value) <= 32767)
    edit = pending.pop(len(rows), None)
    rows.append(dict(section=section, label=label, text=value, locked=locked))
    if edit is not None:
        check(not locked and value == edit['before'])
        return edit['text']

def save(path, root):
    changed[path] = xml.tostring(root, encoding='UTF-8', xml_declaration=True, standalone=True)
    check(len(changed[path]) <= 8*MiB)

def paragraphs(path, section, ns):
    root = parse(path)
    dirty = False
    for i, block in enumerate(root.iter(ns+'p'), 1):
        texts = block.findall('./'+ns+'r/'+ns+'t')
        value = ''.join(t.text or '' for t in texts)
        if not value.strip(): continue
        # Preserve fields, complex runs and embedded objects by leaving those paragraphs alone.
        allowed = {ns+tag for tag in ['pPr', 'r', 'endParaRPr', 'proofErr', 'bookmarkStart', 'bookmarkEnd']}
        locked = any(node.tag not in allowed for node in block)
        locked |= any(node.tag not in {ns+'rPr', ns+'t'} for r in block.findall(ns+'r') for node in r)
        text = row(section, '第 '+str(i)+' 段', value, locked)
        if text is None: continue
        check(not any(ch in text for ch in '\r\n\t'))
        texts[0].text = text
        if ns == w: texts[0].set(space, 'preserve')
        for node in texts[1:]: node.text = ''
        dirty = True
    if dirty: save(path, root)

def ordered(folder, manifest, tag, allowed):
    rels = parse(folder+'/_rels/'+manifest+'.rels')
    targets = {rel.get('Id'): rel.get('Target') for rel in rels if rel.get('TargetMode') != 'External'}
    for i, child in enumerate(parse(folder+'/'+manifest).iter(tag), 1):
        target = targets[child.get(rid)]
        path = posixpath.normpath(posixpath.join(folder, target)).lstrip('/')
        check(re.fullmatch(folder+'/'+allowed, path))
        yield i, child, path

def sheet(path, section, shared):
    root = parse(path)
    if root.find(x+'sheetProtection') is not None: return
    dirty = False
    for block in root.iter(x+'row'):
        if block.get('hidden') in ['true', '1']: continue
        for cell in block.findall(x+'c'):
            address = cell.get('r')
            kind = cell.get('t', 'n')
            formula = cell.find(x+'f')
            value = cell.findtext(x+'v') or ''
            if formula is not None: value = '='+str(formula.text or '')
            elif kind == 's':
                check(0 <= int(value) < len(shared))
                value = shared[int(value)]
            elif kind == 'inlineStr':
                value = ''.join(t.text or '' for t in cell.iter(x+'t'))
            if not value: continue
            # Spreadsheet formulas and numbers are not prose. Never reinterpret a
            # newly typed "=" as a formula, nor mutate a shared string globally.
            text = row(section, address, value, formula is not None or kind not in ['s', 'inlineStr'])
            if text is None: continue
            for node in list(cell):
                if node.tag in {x+'v', x+'is'}: cell.remove(node)
            cell.set('t', 'inlineStr')
            inline = xml.Element(x+'is')
            cell.insert(0, inline)
            node = xml.SubElement(inline, x+'t')
            node.set(space, 'preserve')
            node.text = text
            dirty = True
    if dirty: save(path, root)

if fmt == 'docx':
    if 'word/settings.xml' in names:
        protected = parse('word/settings.xml').find(w+'documentProtection')
        check(protected is None or protected.get(w+'enforcement') in ['0', 'false', 'off'])
    paragraphs('word/document.xml', 'Word 正文', w)
elif fmt == 'pptx':
    for i, child, path in ordered('ppt', 'presentation.xml', p+'sldId', r'slides/slide[0-9]+\.xml'):
        paragraphs(path, '幻灯片 '+str(i), a)
elif fmt == 'xlsx':
    shared = []
    if 'xl/sharedStrings.xml' in names:
        for item in parse('xl/sharedStrings.xml').findall(x+'si'):
            shared.append(''.join(t.text or '' for t in item.iter(x+'t')))
    for i, child, path in ordered('xl', 'workbook.xml', x+'sheet', r'worksheets/sheet[0-9]+\.xml'):
        if child.get('state','visible') == 'visible':
            sheet(path, child.get('name'), shared)
check(rows and not pending)
if edits is None:
    print(json.dumps(rows, ensure_ascii=False))
else:
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for item in infos:
            name = item.filename
            z.writestr(name, changed[name] if name in changed else parts.read(item))
            check(out.tell() <= 12*MiB)
    check(out.tell() <= 12*MiB)
    sys.stdout.buffer.write(out.getvalue())
`

/** @param edits - Renderer edits. @returns Bounded, serializable input or a refusal. */
function validate(edits: unknown): Change[] | null {
  if (edits === null) return null
  requireMedia(Array.isArray(edits) && edits.length <= 5000, '修改数量超出上限。')
  let length = 0
  return edits.map((item: Partial<Change> | null) => {
    requireMedia(item && typeof item === 'object' && typeof item.index === 'number' && Number.isSafeInteger(item.index)
      && item.index >= 0 && typeof item.before === 'string' && typeof item.text === 'string'
      && item.text.length <= 32767 && item.text.trim() && item.before.length <= 32767, '修改无效，请保留非空段落。')
    length += item.text.length + item.before.length
    requireMedia(length <= 1200000, '编辑内容过长。')
    return { index: item.index, before: item.before, text: item.text }
  })
}

/** @param python - Host-owned interpreter path. @param bytes - Selected OOXML file.
 * @param format - Validated file type. @param edits - Null to read the outline, otherwise export a new package.
 * @returns A bounded outline or finished ZIP, never a path from a client.
 */
export async function office(python: string | undefined, bytes: Buffer, format: string, edits: unknown) {
  requireMedia(python, '请在包含文档处理环境的 MediaDesk 客户端中打开。')
  const header = JSON.stringify({ format, edits: validate(edits) }) + '\n'
  requireMedia(Buffer.byteLength(header) <= 4 * 1024 * 1024, '编辑内容过长。')
  const output = await new Promise<Buffer>((resolve, reject) => {
    const child = execFile(python, ['-I', '-B', '-c', program], {
      env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' },
      encoding: 'buffer', maxBuffer: 12 * 1024 * 1024, timeout: 12000, killSignal: 'SIGKILL',
    }, (error, stdout) => {
      if (error) reject(new MediaError('无法处理这份 Office 文档。请选择未加密、不含宏或嵌入对象且有可读正文的文件，最多 5000 段或单元格。'))
      else resolve(stdout)
    })
    child.stdin?.on('error', () => { /* Handled by the exit callback. */ })
    child.stdin?.write(header)
    child.stdin?.end(bytes)
  })
  if (edits !== null) return output
  const rows = JSON.parse(output.toString('utf8')) as OfficeRow[]
  requireMedia(Array.isArray(rows) && rows.length > 0 && rows.length <= 5000 && rows.every((row: OfficeRow | null) =>
    typeof row?.text === 'string' && typeof row.section === 'string' && typeof row.locked === 'boolean'
    && typeof row.label === 'string'), '文档结构无法读取。')
  return rows
}
