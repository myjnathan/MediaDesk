/** Build the local preview helper only in a freshly materialized desktop runtime. */
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { cuaApplicationDigest } from '../../../scripts/cua-helper/payload.ts'
import { matchingArchitecture } from './native-package-builds.mjs'

/** @param root - Disposable package runtime. @param arch - Target CPU.
 * @returns The verified standalone bundle carried by the preview.
 */
export function buildMediaDeskCua(root: string, arch: string): string {
  if (process.platform !== 'darwin' || (arch !== 'arm64' && arch !== 'x64')) throw Error('MediaDesk preview requires a macOS build host and target')
  const native = join(realpathSync(root), 'node_modules/@deepseek-ai/dsh-cua-macos/native')
  const source = resolve(import.meta.dirname, '../../../packages/computer-use/cua-macos/native')
  if (realpathSync(native) !== native || realpathSync(source) === native) throw Error('Preview native target must belong to the staged runtime')
  const folder = join(native, 'bin')
  mkdirSync(folder, { recursive: true })
  if (realpathSync(folder) !== folder) throw Error('Preview helper output cannot be a link')
  const stage = mkdtempSync(join(folder, '.preview-'))
  const target = join(folder, 'darwin-' + arch)
  try {
    execFileSync('/usr/bin/xcrun', ['python3', join(source, 'build_app.py'), '--arch', arch === 'x64' ? 'x86_64' : arch,
      '--variant', 'mediadesk', '--output-directory', stage], { cwd: source, stdio: 'inherit' })
    const record = JSON.parse(readFileSync(join(stage, 'current.json'), 'utf8')) as { variant?: string; bundle?: string }
    if (record.variant !== 'mediadesk' || !record.bundle || !/^[a-f0-9]{64}$/.test(record.bundle)
      || readdirSync(stage).length !== 2) throw Error('MediaDesk helper receipt is incomplete')
    const bundle = join(record.bundle, 'MediaDesk Computer Use.app')
    const app = join(stage, bundle)
    if (cuaApplicationDigest(app) !== record.bundle) throw Error('MediaDesk helper generation mismatch')
    for (const exe of ['MacOS/dsh-cua-native', 'Helpers/dsh-app-cast-helper']) {
      const path = join(app, 'Contents', exe)
      if (!(lstatSync(path).mode & 0o111) || !matchingArchitecture(readFileSync(path), { arch, platform: 'darwin' })) {
        throw Error('MediaDesk helper has an unexpected executable: ' + exe)
      }
    }
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', '-R=identifier "com.myjnathan.mediadesk.preview.computer-use"', app])
    // Only packaged generations from the disposable install, never the source checkout or user cache.
    if (existsSync(target)) {
      if (!lstatSync(target).isDirectory()) throw Error('Unexpected helper target')
      renameSync(target, join(stage, 'previous'))
      rmSync(join(stage, 'previous'), { recursive: true })
    }
    renameSync(stage, target)
    return join(target, bundle)
  } finally { if (existsSync(stage)) rmSync(stage, { recursive: true, force: true }) }
}
