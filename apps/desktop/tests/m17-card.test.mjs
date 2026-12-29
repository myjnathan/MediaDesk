/** Exercise the staged studio tool with only the transport and the author events supplied locally. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'

const sentence = '将封面图片中的“最远不是终点”改成“距离不是叙事终点”，保留原说明。'
const get = { area:'media', action:'get' }
const update = { ...get, action:'update', id:'work', revision:'rev', mediaId:'cover.png', instruction:sentence }
const old = { id:'work', revision:'rev', source:'draft', sample:false, status:'ready', media:['cover.png','other.png'] }

async function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(),'alca-card-'))
  t.after(() => rmSync(folder, { recursive:true,force:true }))
  const root = dirname(resolve(execFileSync('git',['rev-parse','--git-common-dir'],{ encoding:'utf8' }).trim()))
  mkdirSync(join(folder,'node_modules/@deepseek-ai'),{ recursive:true })
  symlinkSync(join(root,'packages/core/tools'),join(folder,'node_modules/@deepseek-ai/dsh-tools'),'dir')
  const path = join(folder,'studio.mjs')
  copyFileSync(join(import.meta.dirname,'../scripts/mediadesk-studio.mjs'),path)
  const { apply } = await import(path)
  const events = []
  const sent = []
  const session = { id:'one', snapshotEvents:() => events }
  const host = Object.assign(new EventEmitter(), { env:{ MEDIADESK_PREVIEW_HOST:'1' }, connected:true })
  let changed = false
  host.send = ({ request }) => {
    sent.push(request.args)
    const result = { ok:true, data:old }
    if (request.args.action === 'update') {
      changed = true
      result.data = { status:'applying',mediaId:update.mediaId }
    } else if (changed) result.data = { ...old, revision:'next', media:['new.png','other.png'],
      cardEdit:{ original:'cover.png',page:1,file:'new.png',revision:'rev',from:'最远不是终点',to:'距离不是叙事终点' } }
    host.emit('message',{ type:'mediadesk-studio:result', requestId:request.requestId,result })
  }
  t.mock.getter(globalThis,'process',() => host)
  let tool
  apply({ on:(_, stop) => t.after(stop), tools:{ register:value => { tool = value } } })
  return {
    sent, description:tool.description,events,
    say:(content,kind='user') => events.push({ type:'user/message', time:Date.now(), seq:events.length+1, data:{ source:{ kind },content } }),
    run:async args => JSON.parse(await tool.execute(args,{ agent:{ session },signal:new AbortController().signal })),
  }
}

test('a live image text request goes to media exactly once, even after a context notice',async t => {
  const { say, run, sent, description } = await fixture(t)
  assert.match(description,/封面.*改字.*media.update/)
  say(sentence)
  say('工具已恢复','ptc-mode')
  const read = await run(get)
  assert.equal(read.textTarget,undefined)
  assert.match(read.nextStep,/media.update/)
  await run(update)
  const after = await run(get)
  assert.deepEqual(after.data.media,['new.png','other.png'])
  assert.match(after.nextStep,/已暂存.*撤销/)
  await assert.rejects(run(update))
  await assert.rejects(run({ ...update,instruction:'删除第一张' }))
  assert.deepEqual(sent,[get,update,get])
})

test('preservation constraints do not require another author reply or let the model change the replacement',async t => {
  const { say, run, sent } = await fixture(t)
  const text = sentence + '不要改其他页。'
  say(text)
  await run({ ...update,instruction:sentence.replace('距离不是叙事终点','模型另拟') })
  assert.deepEqual(sent,[{ ...update,instruction:text }])
})

test('card changes never authorize editing metadata, batch replacement, another page, refusal or ambiguous consent',async t => {
  const { say, run, sent } = await fixture(t)
  say(sentence)
  for (const change of [{ title:'别的标题' },{ cards:['替换\n整稿'] }]) {
    await assert.rejects(run({ area:'works',action:'update',id:'work',revision:'text',...change }))
  }
  await assert.rejects(run({ ...update,instruction:'第二张调暖' }))
  await assert.rejects(run({ ...update,instruction:'删除第一张' }))
  for (const text of ['可以','先别改了', '把图中的字改一下', '不要' + sentence, sentence + '算了', '第二张调暖']) {
    say(text)
    await assert.rejects(run(update))
  }
  assert.deepEqual(sent,[])
})

test('line wraps, a separator and an unquoted replacement still count as a single command',async t => {
  const { say,run,sent } = await fixture(t)
  say('将封面图片中的远航，\n改成：\n海天之间')
  await run({ ...update,instruction:'将封面图片中的远航改成海天之间' })
  assert.equal(sent[0].instruction,'将封面图片中的远航，改成：海天之间')
})

test('an incomplete correction cannot write the title or authorize an unrelated edit',async t => {
  const { say,run,sent } = await fixture(t)
  say('图片中的没改')
  const read = await run(get)
  assert.equal(read.textTarget,undefined)
  assert.match(read.nextStep,/原文.*新文字/)
  await assert.rejects(run({ area:'creation',action:'update',id:'work',revision:'text',title:'改稿' }))
  await assert.rejects(run({ ...update,instruction:'第一张调暖' }))
  await assert.rejects(run(update))
  assert.deepEqual(sent,[get])
})

test('the older card text is only a verification hint and never supplies an editing instruction',async t => {
  const { say,run,sent,events } = await fixture(t)
  events.push({ type:'tool/call',seq:1,data:{ name:'mediadesk_studio',arguments:JSON.stringify({cards:['最远不是终点\n沿途风景']}) } })
  say(sentence)
  await run(update)
  assert.deepEqual(sent,[{ ...update,instruction:sentence+'；原卡标题「最远不是终点」；原卡说明「沿途风景」' }])
})

test('retains the author’s page when the model only transcribes the two phrases',async t => {
  const { say,run,sent } = await fixture(t)
  say(sentence)
  await run({ ...update,instruction:'将“最远不是终点”改成“距离不是叙事终点”' })
  assert.deepEqual(sent,[update])
})
