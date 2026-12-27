/** Platform tools decline extra parameters, unrestricted URLs, and automatic posting. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseHandoff, destination, allowedPage, eligibleEditor } from '../src/studio-platforms.ts'

test('overseas handoffs use a fixed dashboard and an explicit browser action only', () => {
  for (const [platform, url] of [
    ['tiktok', 'https://www.tiktok.com/tiktokstudio'],
    ['instagram', 'https://www.instagram.com/'],
    ['youtube', 'https://studio.youtube.com/'],
  ]) {
    for (const op of ['dashboard', 'browser']) {
      const request = parseHandoff({ op, platform })
      assert.equal(destination(request), url)
      assert(allowedPage(platform, url))
      assert(!allowedPage(platform, 'https://accounts.google.com/'))
      assert(!eligibleEditor(platform, url))
    }
    assert.throws(() => parseHandoff({ op: 'browser', platform, url: 'https://example.org' }))
    assert.throws(() => parseHandoff({ op: 'compose', platform, reviewed: true, version: 1, workId: 'test', files: [], body: 'body', title: 'title' }))
  }
  assert.throws(() => parseHandoff({ op: 'browser', platform: 'douyin' }))
})

test('station requests name a single read with no caller arguments or navigation', () => {
  for (const op of ['station-check', 'station-list']) {
    const request = { op, platform: 'douyin' }
    assert.deepEqual(parseHandoff(request), request)
    for (const extra of [{ platform: 'x' }, { args: ['login'] }, { file: '/tmp/test' }, { env: {} }, { body: 'text' }]) {
      assert.throws(() => parseHandoff({ ...request, ...extra }))
    }
  }
  for (const op of ['station-login', 'station-update', 'station-upload', 'station-submit']) {
    assert.throws(() => parseHandoff({ op, platform: 'douyin' }))
  }
  const guide = parseHandoff({ op: 'station-guide', platform: 'douyin' })
  assert.equal(destination(guide), 'https://creator.douyin.com/doubridge/portal/guide')
  assert(!eligibleEditor('douyin', destination(guide)))
})
