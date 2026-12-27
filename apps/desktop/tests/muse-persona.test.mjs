import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const dir = join(process.env.MUSE_DSH || 'apps/desktop/.desktop-build/targets/mac-arm64/dsh', 'node_modules/@deepseek-ai/dsh-web-app')
const read = path => readFileSync(join(dir, path + '.patch.yml'), 'utf8')
test('preview defaults and restored profiles have a single creator identity', () => {
  assert.match(read('cordis'), /default: standard/)
  assert.match(read('cordis'), /includeHarnessIdentity: false/)
  for (const name of ['standard','ptc','chat','minimal','cordis']) {
    const profile = read('presets/' + name)
    assert.match(profile, /Muse.{0,30}Media Desk/)
    assert.doesNotMatch(profile, /You are a coding agent|customize DeepSeek Harness|software engineer assistant/)
  }
})
test('creator profile omits development capabilities but retains creative tools', () => {
  const standard = read('presets/standard')
  assert.doesNotMatch(standard, /id: (tool-bash|tool-pwsh|tool-cordis|tool-plugin-manager|tool-subagent|agent-instructions)\b|customSkillDirs/)
  assert.match(standard, /includeDefaultRoots: false/)
  for (const id of ['tool-fs','tool-web','tool-document','tool-skill','compaction']) assert(standard.includes('id: '+id))
  assert.match(read('cordis'), /id: harness-dev-context\s+disabled: true/)
})

test('the default creative agent delivers a native platform draft with ordered images', () => {
  for (const profile of [read('cordis'), read('presets/standard')]) {
    assert.ok(profile.includes('右侧对应平台的图文稿'))
    assert.ok(profile.includes('mediadesk_studio'))
    assert.ok(profile.includes('mediaCount'))
    assert.ok(profile.includes('不要打包'))
  }
})
