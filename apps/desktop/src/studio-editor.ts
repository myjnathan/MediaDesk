/** User-directed handover of a private working copy to a local signed editor. */
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { photoCopy, type CopyRequest } from './studio-photo.ts'
import { mediaPath } from './studio-media.ts'

const execute = promisify(execFile)
const known = new Map([
  ['预览', ['/System/Applications/Preview.app']],
  ['Adobe Photoshop', ['/Applications/Adobe Photoshop.app']],
  ['QuickTime Player', ['/System/Applications/QuickTime Player.app']],
  ['剪映专业版', ['/Applications/剪映专业版.app', '/Applications/JianyingPro.app']],
  ['Final Cut Pro', ['/Applications/Final Cut Pro.app']],
  ['DaVinci Resolve', ['/Applications/DaVinci Resolve/DaVinci Resolve.app', '/Applications/DaVinci Resolve.app']],
  ['Adobe Premiere Pro', ['/Applications/Adobe Premiere Pro.app']],
  ['CapCut', ['/Applications/CapCut.app']],
  ['Blender', ['/Applications/Blender.app']],
])

/** @param editor - Fixed application label, never a path. @returns Verified app or no selection. */
export async function editorTarget(editor: unknown): Promise<string | undefined> {
  if (process.platform !== 'darwin' || typeof editor !== 'string') return
  const entries = known.get(editor)
  if (!entries) return
  const candidates = [...entries]
  if (editor === 'Adobe Photoshop') {
    const folders = await readdir('/Applications').catch(() => [] as string[])
    for (const name of folders.filter(item => /^Adobe Photoshop 20\d\d$/.test(item)).sort().reverse()) {
      candidates.push(join('/Applications',name,name + '.app'))
    }
  }
  if (editor === 'Adobe Premiere Pro') {
    const folders = await readdir('/Applications').catch(() => [] as string[])
    for (const folder of folders.filter(name => /^Adobe Premiere Pro 20\d\d$/.test(name)).sort().reverse()) {
      candidates.push(join('/Applications', folder, folder + '.app'))
    }
  }
  for (const path of candidates) {
    try {
      if (await realpath(path) !== path || !(await lstat(path)).isDirectory()) continue
      const requirement = editor === 'Adobe Photoshop' ? 'anchor apple generic and identifier "com.adobe.Photoshop"'
        : editor === '预览' ? 'anchor apple and identifier "com.apple.Preview"' : 'anchor apple generic'
      await execute('/usr/bin/codesign', ['--verify', '--strict', '-R=' + requirement, path], { timeout: 12000 })
      return path
    } catch { /* Unavailable or not signed by an Apple-issued identity. */ }
  }
  return
}

type Delivery = (application: string, file: string) => Promise<void>
async function launch(application: string, file: string) {
  await execute('/usr/bin/open', ['-a', application, file], { timeout: 12000 })
}

/** @param root - Profile-owned Studio folder. @param payload - Target and opaque export ID.
 * @param deliver - LaunchServices request, replaceable by a non-launching test.
 * @returns Delivery state only. No claim that the application imported or edited the clip.
 */
export async function openEditorCopy(root: string, payload: CopyRequest, deliver: Delivery = launch) {
  if (payload.op === 'photo-open' || payload.op === 'photo-read') return photoCopy(root,payload,editorTarget,deliver)
  if (payload.editor === '预览' || payload.editor === 'Adobe Photoshop') return { ok:false }
  let name: string | undefined
  try {
    if (typeof payload.file !== 'string' || !payload.file.endsWith('.mp4')) throw Error()
    const original = await mediaPath(join(root, 'Exports'), payload.file)
    const target = await editorTarget(payload.editor)
    if (!target) return { ok: false, error: '未确认本机目标应用，请先检查安装和签名。' }
    const folder = join(root, 'Projects')
    await mkdir(folder, { mode: 0o700, recursive: true })
    if (!(await lstat(folder)).isDirectory()) throw Error()
    const source = await open(original, constants.O_RDONLY | constants.O_NOFOLLOW)
    const label = 'MediaDesk-剪辑-' + randomUUID() + '.mp4'
    const path = join(folder, label)
    try {
      const bytes = await source.readFile()
      if (bytes.subarray(4, 8).toString('ascii') !== 'ftyp') throw Error()
      const out = await open(path, 'wx', 0o600)
      try { await out.writeFile(bytes) }
      catch (reason) { await rm(path, { force: true }); throw reason }
      finally { await out.close() }
      name = label
    } finally { await source.close() }
    await deliver(target, path)
    return { ok: true, name, application: target }
  } catch {
    return name ? { ok: false, name, error: '已创建工作副本，打开结果不明。请先检查目标窗口，不自动重试。' }
      : { ok: false, error: '无法准备剪辑副本，请检查视频和存储空间。' }
  }
}
