/** Only a local preflight. The Host still opens and validates the actual files. */
import type { MediaFile } from './studio-media.ts'

/**
 * Check the size and availability of the selected exports, independent of platform limits.
 * @param chosen - Saved identifiers selected by the author.
 * @param files - Last successful directory listing. Null on failure, undefined while reading.
 * @param mode - Automatic handoff caps the combined payload. A manual album opens only the website.
 * @returns A short display message and whether file handling can proceed.
 */
export function preflight(chosen: string[], files: MediaFile[] | null | undefined, mode: 'automatic' | 'manual' = 'automatic'): { ready: boolean; message: string } {
  if (!chosen.length) return { ready: true, message: '未选择附件' }
  if (files === undefined) return { ready: false, message: '正在核对本机副本…' }
  if (!files) return { ready: false, message: '无法读取副本库，请重新核对或在官网手动选择。' }
  const available = new Map(files.map(row => [row.file, row.size]))
  const missing = chosen.filter(file => !available.has(file))
  if (missing.length && mode === 'manual') {
    const positions = missing.map(file => String(chosen.indexOf(file) + 1)).join('、')
    return { ready: false, message: '未找到 ' + String(missing.length) + ' 份副本（第 ' + positions + ' 张）。请恢复文件后重新核对。' }
  }
  if (missing.length) return { ready: false, message: '未找到 ' + String(missing.length) + ' 份副本。请恢复文件或取消勾选。' }
  const sizes = chosen.map(file => available.get(file) ?? 0)
  if (new Set(chosen).size !== chosen.length || sizes.some(n => !Number.isSafeInteger(n) || n <= 0)) {
    return { ready: false, message: '请检查重复或空白附件，必要时重新导出。' }
  }
  const bytes = sizes.reduce((sum, size) => sum + size, 0)
  const mb = bytes / (1024 * 1024)
  const size = mb < 1 ? String(Math.ceil(bytes / 1024)) + ' KiB' : mb.toFixed(2) + ' MiB'
  if (mode === 'manual') {
    if (sizes.some(n => n > 128 * 1024 * 1024)) return { ready: false, message: '单张图片超过本机 128 MiB 上限，请重新导出。' }
    return { ready: true, message: '已核对 ' + String(chosen.length) + ' 份副本 · ' + size }
  }
  if (mb > 32) return { ready: false, message: '已超过本机 32 MiB 交接上限。可在官网手动选择，或精简所选附件。' }
  return { ready: true, message: '已选 ' + size + ' · 本机交接上限 32 MiB' }
}

/**
 * The thumbnail component reads an entire file. Limit both individual reads and all mounted previews.
 * @param ordered - Image references in the saved order.
 * @param files - Last successful directory listing, absent until a complete read.
 * @returns Copies small enough to preview. Larger files keep their numbered controls.
 */
export function previewableImages(ordered: string[], files: MediaFile[] | null | undefined) {
  const allowed = new Set<string>()
  if (!files) return allowed
  const sizes = new Map(files.map(row => [row.file, row.size]))
  let budget = 16 * 1024 * 1024
  for (const file of ordered) {
    const size = sizes.get(file) ?? 0
    if (!Number.isSafeInteger(size) || size <= 0 || size > 4 * 1024 * 1024 || size > budget) continue
    allowed.add(file)
    budget -= size
  }
  return allowed
}
