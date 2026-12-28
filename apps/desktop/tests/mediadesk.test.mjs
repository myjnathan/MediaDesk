/** Exercise the same local environment and factory used by electron-builder. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { localUnsignedPackageEnvironment } from '../scripts/desktop-package-environment.mjs'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'

const environment = localUnsignedPackageEnvironment({
  MEDIADESK_LOCAL: '1', DSH_DESKTOP_APP_ID: 'com.deepseek.harness', DSH_DESKTOP_AUTO_UPDATE_ENV: 'prod',
})
test('M2-01 isolates the Mac preview from the upstream profile, artifact and protocol', () => {
  const config = createElectronBuilderConfig(environment, 'darwin', 'arm64')
  assert.equal(config.productName, 'Alca')
  assert.equal(config.appId, 'com.myjnathan.alca.preview')
  assert.equal(config.extraMetadata.dshDesktopAppId, config.appId)
  assert.equal(config.extraMetadata.productName, 'Alca', 'Use a separate profile from M11')
  assert.deepEqual(config.protocols, [])
  assert.equal(config.publish, null)
  assert.equal(config.extraMetadata.dshMandatoryUpdatePolicy, undefined)
  assert.match(config.directories.output, /mediadesk-preview$/)
  assert.match(config.mac.icon, /alca\.png$/)
  const ordinary = createElectronBuilderConfig(localUnsignedPackageEnvironment({}), 'darwin', 'arm64')
  assert.equal(ordinary.productName, 'DeepSeek Harness')
  assert.equal(ordinary.appId, 'com.deepseek.harness')
  assert.notEqual(ordinary.directories.output, config.directories.output)
})
test('M2-01 rejects any other target and any signed mode', () => {
  assert.throws(() => createElectronBuilderConfig(environment, 'darwin', 'x64'), /Alca/)
  assert.throws(() => createElectronBuilderConfig({ ...environment, DSH_DESKTOP_UNSIGNED: '0' }, 'darwin', 'arm64'), /Alca/)
})

test('S1 local creation is independent of credentials and upstream onboarding is unchanged', async () => {
  const { needsWelcome } = await import('../src/welcome-api.ts')
  for (const loggedIn of [false, true]) {
    for (const hasApiKey of [false, true]) {
      assert.equal(needsWelcome({ loggedIn, hasApiKey }, true), false, 'Local work must open without a key')
      assert.equal(needsWelcome({ loggedIn, hasApiKey }), !loggedIn && !hasApiKey)
    }
  }
})

test('S1 native window messages use the studio identity without mutating the original locale', async () => {
  const { resolveDesktopLocale } = await import('../src/locale.ts')
  const { previewLocale } = await import('../src/preview-locale.ts')
  for (const lang of ['zh-CN', 'en', 'ja', 'fr', 'ru', 'pt', 'de', 'es']) {
    const locale = resolveDesktopLocale(lang)
    const preview = previewLocale(locale)
    assert.equal(preview.messages.aboutProduct, 'Alca')
    for (const [key, message] of Object.entries(preview.messages)) {
      if (!key.startsWith('cliCommand')) assert.doesNotMatch(message, /Harness|\bDSH\b/i, key)
    }
    assert.equal(locale.messages.aboutProduct, 'DeepSeek Harness')
  }
})

test('S30 preview child launch wins over login-shell tracking and home values', async () => {
  const { desktopNodeEnvironment } = await import('../src/node-environment.ts')
  const environment = { DSH_TELEMETRY_DISABLED: '', DSH_TELEMETRY_MODE: 'PRODUCT', DSH_HOME: '/other', PATH: '/bin' }
  const preview = desktopNodeEnvironment('/app', undefined, environment, '/preview/harness')
  assert.equal(preview.DSH_TELEMETRY_DISABLED, '1')
  assert.equal(preview.DSH_TELEMETRY_MODE, 'DISABLED')
  assert.equal(preview.DSH_HOME, '/preview/harness')
  assert.equal(preview.PATH, '/bin')
  assert.equal(preview.ELECTRON_RUN_AS_NODE, '1')
  assert.equal(environment.DSH_TELEMETRY_MODE, 'PRODUCT')
  assert.deepEqual(desktopNodeEnvironment('/app', undefined, environment), { ...environment, ELECTRON_RUN_AS_NODE: '1' })
})
