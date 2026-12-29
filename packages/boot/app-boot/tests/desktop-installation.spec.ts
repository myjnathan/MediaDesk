/** The packaged Host recomposes its profile again when file watching starts. */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import * as include from '@deepseek-ai/cordis-plugin-include'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as links from '../src/profile-resolution/legacy-links.ts'
import { createRuntimeResolution, initProfile, loadOverlayPatches, loadProfileDirectory } from '../src/index.ts'

function desktop() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-archive-')))
  const root = join(home, 'app.asar', 'dsh', 'node_modules')
  const installAnchor = join(root, '@deepseek-ai', 'dsh', 'package.json')
  const profile = join(home, 'profiles', 'desktop')
  vi.stubGlobal('process', Object.create(process, {
    resourcesPath: { value: home },
    versions: { value: { ...process.versions, electron: '42' } },
  }))
  vi.stubEnv('ELECTRON_RUN_AS_NODE', '1')
  onTestFinished(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    rmSync(home, { recursive: true, force: true })
  })
  const save = (file: string, text: string) => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  save(installAnchor, JSON.stringify({ name: '@deepseek-ai/dsh', dependencies: { child: '*', nested: '*', optional: '*' } }))
  save(join(root, 'child', 'package.json'), JSON.stringify({ name: 'child', dependencies: { nested: '*' } }))
  save(join(root, 'child', 'node_modules', 'nested', 'package.json'), JSON.stringify({ name: 'nested', version: '9' }))
  save(join(root, 'nested', 'package.json'), JSON.stringify({ name: 'nested', version: '1' }))
  initProfile(profile, [])
  return { home, root, profile, installAnchor, save }
}

it('reuses the archive installation traversal but still notices new external and profile packages', async () => {
  const { home, root, installAnchor, save, profile } = desktop()
  const read = vi.spyOn(links, 'realModuleDirectory')
  const traversals = () => read.mock.calls.filter(([path]) => path === join(root, 'child')).length
  const initial = await createRuntimeResolution({ home, installAnchor, profile: loadProfileDirectory('dsh', profile, installAnchor) })
  expect(traversals()).toBe(1)
  save(join(profile, 'package.json'), '{"name":"dsh-profile-desktop","dependencies":{"user-plugin":"*"}}')
  save(join(profile, 'node_modules', 'user-plugin', 'package.json'), '{"name":"user-plugin"}')
  const next = await initial.computeLatestResolution()
  expect(next.localPackageNames).toContain('user-plugin')
  expect(next.entries.find(row => row.name === 'nested')?.version).toBe('1')
  expect(traversals()).toBe(1)
  save(join(home, 'node_modules', 'optional', 'package.json'), '{"name":"optional","version":"1"}')
  const added = await next.computeLatestResolution()
  expect(added.entries.find(row => row.name === 'optional')?.version).toBe('1')
  save(join(home, 'node_modules', 'optional', 'package.json'), '{"name":"optional","version":"2"}')
  expect((await added.computeLatestResolution()).entries.find(row => row.name === 'optional')?.version).toBe('2')
})

it('does not retain a symlink target outside the archive', async () => {
  const { home, root, installAnchor, save } = desktop()
  const linked = join(home, 'linked')
  save(join(linked, 'package.json'), '{"name":"optional","version":"1"}')
  symlinkSync(linked, join(root, 'optional'), 'junction')
  const first = await createRuntimeResolution({ home, installAnchor })
  save(join(linked, 'package.json'), '{"name":"optional","version":"2"}')
  expect((await first.computeLatestResolution()).entries.find(row => row.name === 'optional')?.version).toBe('2')
})

it('parses unchanged packaged YAML just once, isolates callers and rereads changed patches', () => {
  const { root, save, profile } = desktop()
  const file = join(root, 'child', 'cordis.patch.yml')
  save(file, '- id: original')
  const parse = vi.spyOn(include, 'parseEntryYaml')
  loadOverlayPatches('dsh', file).pop()
  expect(loadOverlayPatches('dsh', file)).toEqual([{ id: 'original' }])
  expect(parse).toHaveBeenCalledTimes(1)
  save(file, '- id: replacement')
  expect(loadOverlayPatches('dsh', file)).toEqual([{ id: 'replacement' }])
  const local = join(profile, 'cordis.patch.yml')
  save(local, '- id: original')
  loadOverlayPatches('dsh', local)
  loadOverlayPatches('dsh', local)
  expect(parse).toHaveBeenCalledTimes(4)
})
