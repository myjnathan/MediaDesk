import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeText, undoText } from '../src/client/studio-merge.ts'

const base = { title:'海边', body:'晨光', tags:'#日出' }

test('an unchanged echo of the original body cannot replace a newer paragraph', () => {
  const live = { ...base, body:'作者新写的正文' }
  const edit = mergeText(base,live,{ title:'潮汐', body:base.body })
  assert.deepEqual(edit.patch,{ title:'潮汐' })
  assert.deepEqual(edit.conflicts,[])
})

test('separate safe fields from a concurrent edit to the same field', () => {
  const live = { ...base, title:'作者标题' }
  const edit = mergeText(base,live,{ title:'另一个标题', tags:'' })
  assert.deepEqual(edit.patch,{ tags:'' })
  assert.deepEqual(edit.conflicts,[{ field:'title', before:'海边', current:'作者标题', proposed:'另一个标题' }])
})

test('a later edit to an applied field takes priority over undo', () => {
  const step = mergeText(base,base,{ title:'小雀', tags:'' })
  assert.deepEqual(step.undo,[{ field:'title', before:'海边', after:'小雀' },{ field:'tags', before:'#日出', after:'' }])
  assert.deepEqual(undoText(step.undo,{ title:'作者', body:'新写一段', tags:'' }),{ tags:'#日出' })
})

test('identical edits and omitted fields produce no undo history', () => {
  assert.deepEqual(mergeText(base,{ ...base,title:'日落' },{ title:'日落' }),{ patch:{},conflicts:[],undo:[] })
})
