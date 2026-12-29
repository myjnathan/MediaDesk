import assert from 'node:assert/strict'
import test from 'node:test'
import { requestMedia } from '../src/client/studio-media-request.ts'

const target = { id:'article', revision:'r1', media:['first.png','second.png'], title:'海边', channel:'小红书', draft:false }
const update = { area:'media', action:'update', id:target.id, revision:target.revision, mediaId:target.media[1], instruction:'第二张调暖' }
const get = { area:'media', action:'get' }

test('the tool acknowledges the identified change without claiming that rendering already succeeded', () => {
  const calls = []
  const editor = { index:0, request:(...args) => calls.push(args) }
  const result = requestMedia(update,target,editor)
  assert.deepEqual(calls,[[1,update.instruction]])
  assert.deepEqual(result.data,{ status:'applying', mediaId:'second.png', selected:2 })
  assert.equal(requestMedia(get,target,{ ...editor, requested:true }).data.status,'applying')
  assert.equal(requestMedia(get,target,{ ...editor, error:'private /tmp/example' }).data.status,'error')
  assert.doesNotMatch(JSON.stringify(requestMedia(get,target,{ ...editor, error:'private /tmp/example' })),/private/)
  assert.equal(requestMedia(get,target,editor).data.status,'ready')
})

test('stale, missing and ambiguous targets cannot reach the renderer', () => {
  const editor = { request:() => assert.fail('unexpected request') }
  for (const change of [{ id:'moved' },{ revision:'stale' },{ media:['first.png'] },{ media:['second.png','second.png'] }]) {
    assert.equal(requestMedia(update,{ ...target,...change },editor).code,'conflict')
  }
})
