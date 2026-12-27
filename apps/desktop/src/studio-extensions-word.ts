/** Create a new self-contained Open XML document. Only writer-owned filenames enter the archive. */
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, open, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'

const ns = 'http://schemas.openxmlformats.org/'
const drawing = ns + 'drawingml/2006/'
const office = ns + 'officeDocument/2006/relationships'
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const mib = 1024 * 1024
type Part = [name:string, data:string | Buffer]

/** Our generated ASCII part names and <= 12 MiB output fit a plain ZIP32 envelope. */
function packageParts(parts: Part[]) {
  const files: Buffer[] = [], index: Buffer[] = []
  let offset = 0
  for (const [filename, content] of parts) {
    const name = Buffer.from(filename)
    const bytes = typeof content === 'string' ? Buffer.from(content) : content
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50,0)
    header.writeUInt16LE(20,4)
    header.writeUInt16LE(33,12) // DOS 1980-01-01
    header.writeUInt32LE(crc32(bytes),14)
    header.writeUInt32LE(bytes.length,18)
    header.writeUInt32LE(bytes.length,22)
    header.writeUInt16LE(name.length,26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50,0)
    entry.writeUInt16LE(20,4)
    header.copy(entry,6,4)
    entry.writeUInt32LE(offset,42)
    files.push(header,name,bytes)
    index.push(entry,name)
    offset += header.length + name.length + bytes.length
  }
  const directory = Buffer.concat(index)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(parts.length,8)
  end.writeUInt16LE(parts.length,10)
  end.writeUInt32LE(directory.length,12)
  end.writeUInt32LE(offset,16)
  return Buffer.concat([...files,directory,end])
}

function paragraphs(value: unknown, heading = false): string {
  if (typeof value !== 'string' || value.length > 250000 || /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)) throw Error()
  const style = heading ? '<w:rPr><w:b/><w:sz w:val="36"/></w:rPr>' : ''
  return value.split(/\r\n?|\n/).map(line => {
    const escaped = line.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\t','</w:t><w:tab/><w:t xml:space="preserve">')
    return '<w:p><w:r>' + style + '<w:t xml:space="preserve">' + escaped + '</w:t></w:r></w:p>'
  }).join('')
}

function dimensions(bytes: Buffer) {
  if (bytes.length > 32 && bytes.toString('hex',0,8) === '89504e470d0a1a0a' && bytes.toString('ascii',12,16) === 'IHDR'
    && bytes.toString('ascii',bytes.length-8,bytes.length-4) === 'IEND') {
    return { w:bytes.readUInt32BE(16), h:bytes.readUInt32BE(20), ext:'png' }
  }
  if (bytes.readUInt16BE(0) === 0xffd8 && bytes.readUInt16BE(bytes.length-2) === 0xffd9) {
    let cursor = 2
    while (cursor + 9 < bytes.length && bytes[cursor] === 255) {
      const marker = bytes[cursor+1]
      if (marker === 192 || marker === 193 || marker === 194) {
        return { w:bytes.readUInt16BE(cursor+7), h:bytes.readUInt16BE(cursor+5), ext:'jpg' }
      }
      if (marker === 218) break
      cursor += 2 + bytes.readUInt16BE(cursor+2)
    }
  }
  throw Error()
}

function drawingTag(id: number, w: number, h: number) {
  if (!w || !h || w*h > 32000000) throw Error()
  const scale = Math.min(9525, 5300000 / w, 7600000 / h)
  const size = ' cx="' + Math.round(w*scale) + '" cy="' + Math.round(h*scale) + '"'
  const name = ' id="' + id + '" name="Picture ' + id + '"'
  return '<w:p><w:r><w:drawing><wp:inline><wp:extent' + size + '/><wp:docPr' + name + '/>'
    + '<a:graphic><a:graphicData uri="' + drawing + 'picture"><pic:pic><pic:nvPicPr><pic:cNvPr' + name + '/>'
    + '<pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId' + id + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
    + '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext' + size + '/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
    + '</pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
}

function relationships(members: string) {
  return xml + '<Relationships xmlns="' + ns + 'package/2006/relationships">' + members + '</Relationships>'
}

function build(data: Record<string, unknown>) {
  const { title, body, tags, images } = data
  if (typeof title !== 'string' || !title.trim() || typeof body !== 'string' || !body.trim() || !Array.isArray(images) || images.length > 12) throw Error()
  const parts: Part[] = []
  let drawings = '', links = '', total = 0
  for (const [i,image] of images.entries()) {
    if (!(image instanceof Uint8Array) || (total += image.byteLength) > 11*mib) throw Error()
    const bytes = Buffer.from(image)
    const {w,h,ext} = dimensions(bytes)
    const target = 'media/image' + (i+1) + '.' + ext
    parts.push(['word/' + target,bytes])
    drawings += drawingTag(i+1,w,h)
    links += '<Relationship Id="rId' + (i+1) + '" Type="' + office + '/image" Target="' + target + '"/>'
  }
  const text = paragraphs(title,true) + paragraphs(body) + (tags ? paragraphs(tags) : '')
  parts.push(['[Content_Types].xml',xml + '<Types xmlns="' + ns + 'package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'
    + '<Default Extension="jpg" ContentType="image/jpeg"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
  ['_rels/.rels',relationships('<Relationship Id="rId1" Type="' + office + '/officeDocument" Target="word/document.xml"/>')],
  ['word/_rels/document.xml.rels',relationships(links)],
  ['word/document.xml',xml + '<w:document xmlns:w="' + ns + 'wordprocessingml/2006/main" xmlns:r="' + office
    + '" xmlns:wp="' + drawing + 'wordprocessingDrawing" xmlns:a="' + drawing + 'main" xmlns:pic="' + drawing
    + 'picture"><w:body>' + text + drawings + '<w:sectPr/></w:body></w:document>'])
  const result = packageParts(parts)
  if (result.length > 12*mib) throw Error()
  return result
}

/**
 * Export a new Word document under the active desktop workspace.
 * @param data - Explicitly reviewed copy and pictures.
 * @param root - Desktop-owned exports folder.
 * @returns Only the new basename, never an arbitrary path.
 */
export async function writeDocument(data: Record<string,unknown>, root:string) {
  const bytes = build(data)
  await mkdir(root,{recursive:true,mode:0o700})
  if (!(await lstat(root)).isDirectory()) throw Error()
  const file = 'MediaDesk-' + randomUUID() + '.docx'
  const path = join(root,file)
  const handle = await open(path,'wx',0o600)
  try {
    try { await handle.writeFile(bytes); await handle.sync() } finally { await handle.close() }
  } catch (error) { await unlink(path).catch(()=>{}); throw error }
  return {ok:true,file}
}
