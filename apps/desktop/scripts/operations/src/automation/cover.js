import { lstat, readFile, realpath } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
const ASSETS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets')
const assetError = message => Object.assign(new Error(message), { code: 'ASSET_ERROR', status: 400 })
export async function resolveProductionAsset(src, filesDir) {
  const match = /^media-desk\/(files|assets)\/([\w.-]+)$/.exec(src ?? '')
  if (!match || match[2] === '.' || match[2] === '..') throw assetError('Cover/asset must be a plugin-owned local image.')
  const root = match[1] === 'files' ? filesDir : ASSETS_DIR
  const path = join(root, match[2])
  try {
    const rootInfo = await lstat(root)
    if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new Error()
    const info = await lstat(path); const base = await realpath(root); const actual = await realpath(path)
    if (info.isSymbolicLink() || !info.isFile() || !actual.startsWith(base + sep) || info.size > 40000000) throw new Error()
    return path
  } catch { throw assetError('Local asset is missing, unsafe or too large.') }
}
export async function validateProductionAssets(production, filesDir) {
  const sources = new Map()
  for (const asset of [production.cover, ...production.images ?? [], ...production.shots ?? []]) if (asset?.src && !sources.has(asset.src)) sources.set(asset.src, await resolveProductionAsset(asset.src, filesDir))
  return sources
}
