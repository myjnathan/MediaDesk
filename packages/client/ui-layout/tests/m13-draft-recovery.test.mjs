/** Run with node --test to exercise journal recovery without rendering the editor. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { readJournal, writeJournal } from '../src/client/draft-journal.ts'

const blank = { id:'start', base:'saved', channel:'小红书', version:1, kind:'fresh', title:'', body:'', tags:'' }
const saved = { ...blank, id:'notes', title:'还没写完' }
const photo = 'MediaDesk-11111111-1111-4111-8111-111111111111.png'

function fixture(note) {
  let token = JSON.stringify({ entries:[saved,note], active:note.id, revision:'r1', removed:[], positions:{ saved:4 } })
  return { getItem:() => token, setItem:(_key,value) => { token = value } }
}

test('an empty new editor never masks a work or rewrites the old journal on read', () => {
  for (const note of [blank, { ...blank, media:[], title:'  ', body:'\n', tags:' ' }]) {
    const store = fixture(note)
    const original = store.getItem()
    const seen = readJournal(store)
    assert.equal(seen.active, null)
    assert.equal(seen.token, original)
    assert.equal(store.getItem(), original)
    assert.deepEqual(seen.entries, [saved,note])
    assert.deepEqual(seen.positions, { saved:4 })
    writeJournal(store,seen,seen.entries,seen.active,{ saved:5 })
    assert.equal(JSON.parse(store.getItem()).active, null)
    assert.deepEqual(readJournal(store).entries, [saved,note])
    assert.throws(() => writeJournal(store,seen,[],null,{}))
  }
})

test('recovery retains independent content and intentional erasures of existing work', () => {
  for (const patch of [{ title:'标题' }, { body:'正文' }, { tags:'#夜色' }, { media:[photo] },
    { kind:'current', id:'saved', media:[] }, { kind:'derived', media:[] }]) {
    const note = { ...blank, ...patch }
    const seen = readJournal(fixture(note))
    assert.equal(seen.active,note.id)
    assert.deepEqual(seen.entries,[saved,note])
  }
})
