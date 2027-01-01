/** Offline Studio decisions. The project owns the shelf and the journal. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { canPrepareVideo, currentEditorVideo, deferEditorPreview, editorOffers, planEditorDelivery, undoableExport } from '../src/client/motion-delivery.ts'
import { editorPrompt, videoFeedback } from '../src/client/EditorHandoff.ts'

const target = { session:'one', id:'source', revision:'read', version:3, base:'book',
  title:'留白', body:'作者正文', tags:'#摄影', entries:[], works:[], removed:[] }
const job = randomUUID()
const exportClip = { area:'media', action:'motion', id:'source', revision:'read',
  title:'湖面副本', job, mediaId:'MediaDesk-'+job+'.mp4', auto:true }

test('one export makes a separate Douyin draft, preserves copy and follows the same source through reload', () => {
  const result = planEditorDelivery(exportClip,target)
  assert.equal(result.kind,'append')
  const note = result.note
  assert.equal(note.channel,'抖音')
  assert.equal(note.kind,'fresh')
  assert.equal(note.body,'作者正文')
  assert.equal(note.tags,'#摄影')
  assert.deepEqual(note.media,[exportClip.mediaId])
  assert.notEqual(note.id,target.id)
  assert.deepEqual(target.entries,[])
  const restored = JSON.parse(JSON.stringify({...target,entries:[note]}))
  assert.equal(planEditorDelivery(exportClip,restored).kind,'existing')
  assert.equal(editorOffers(restored)[0].file,exportClip.mediaId)
  for (const change of [{session:'two'},{id:'other'}]) {
    const foreign = {...restored,...change}
    assert.deepEqual(editorOffers(foreign),[])
    assert.equal(planEditorDelivery({...exportClip,id:foreign.id},foreign).kind,'conflict')
  }
  const saved = {...note,revisions:[{...note,version:1}]}
  assert.equal(planEditorDelivery(exportClip,{...target,works:[saved]}).kind,'existing')
  assert.equal(planEditorDelivery(exportClip,{...target,removed:[note]}).kind,'conflict')
  assert.equal(planEditorDelivery(exportClip,{...restored,entries:[{...note,media:[]}]}).kind,'conflict')
})

test('stale offers, invalid files and missing sessions cannot write, ordinary renders stay on their own path', () => {
  for (const change of [{revision:'late'},{id:'other'},{title:''},{sample:1}]) {
    assert.equal(planEditorDelivery({...exportClip,...change},target).kind,'conflict')
  }
  assert.equal(planEditorDelivery(exportClip,{...target,session:undefined}).kind,'conflict')
  assert.equal(planEditorDelivery({...exportClip,job:randomUUID()},target),undefined)
  assert.equal(planEditorDelivery({...exportClip,mediaId:'../bad.mp4'},target).kind,'conflict')
  const first = planEditorDelivery(exportClip,target).note
  const next = randomUUID()
  const second = planEditorDelivery({...exportClip,job:next,mediaId:'MediaDesk-'+next+'.mp4'},
    {...target,entries:[first]}).note
  assert.deepEqual(editorOffers({...target,entries:[second,first]}).map(item=>item.id),[next,job])
})

test('a name alone cannot delegate an edit, and occupied or waiting pages never count as ready', () => {
  const fields = {copy:'湖面副本',a:'A.mp4',b:'B.mp4',caption:'留白'}
  for (const change of [{copy:'原件'},{a:'../A.mp4'},{b:'A.mp4'},{caption:''}]) {
    assert.equal(editorPrompt('create',{...fields,...change}),'')
  }
  assert.match(editorPrompt('caption',fields),/inspect.*B.*留白/)
  for (const kind of ['ready','waiting','manual','opened','error','stale','selected','written']) {
    assert.notEqual(videoFeedback({kind}).stage,'ready')
  }
  assert.equal(videoFeedback({kind:'manual',waitingForLogin:true}).stage,'login')
  assert.equal(videoFeedback({kind:'handover'}).stage,'ready')
  assert.equal(videoFeedback({kind:'handover',waitingForLogin:true}).stage,'login')
})

test('only an explicit manual video receipt offers rechecking the current page', () => {
  const message = '请在官网补选话题'
  const receipt = {kind:'manual',canRecheck:true,message}
  assert.deepEqual(videoFeedback(receipt),{stage:'recheck',message})
  assert.equal(videoFeedback({...receipt,waitingForLogin:true}).stage,'login')
  assert.equal(videoFeedback({...receipt,kind:'stale'}).stage,'error')
  assert.equal(videoFeedback({...receipt,kind:'handover'}).stage,'ready')
  assert.equal(videoFeedback({...receipt,kind:'login'}).stage,'error')
  for (const canRecheck of [undefined,false,'true',1]) {
    assert.deepEqual(videoFeedback({kind:'manual',canRecheck,message}),{stage:'error',message})
  }
})

test('an older edit stays playable but cannot authorize preparation after a new export', () => {
  const first = planEditorDelivery(exportClip,target).note
  const secondId = randomUUID()
  const second = planEditorDelivery({...exportClip,job:secondId,mediaId:'MediaDesk-'+secondId+'.mp4'},
    {...target,entries:[first]}).note
  const state = {...target,entries:[first,second]}
  assert.equal(currentEditorVideo(first,state),false)
  assert.equal(currentEditorVideo(second,state),true)
  assert.equal(currentEditorVideo(second,{...state,session:'other'}),false)
  assert.equal(currentEditorVideo(second,{...state,entries:[first]}),false)
  assert.equal(currentEditorVideo(first,{...state,entries:[first],removed:[second]}),false)
})

test('an empty auto-focused chat does not block a delivery, actual inputs still do', async () => {
  const { deferEditorPreview } = await import('../src/client/motion-delivery.ts')
  const editor = (chat, textContent) => ({
    matches: selector => selector === '[data-composer-input]' ? chat : true, textContent,
  })
  assert.equal(deferEditorPreview(null),false)
  assert.equal(deferEditorPreview(editor(true,'')),false)
  assert.equal(deferEditorPreview(editor(true,'正在改第二句')),true)
  assert.equal(deferEditorPreview(editor(true,'\u200b')),true)
  assert.equal(deferEditorPreview(editor(false,'')),true)
})

test('scoped cwd projects ignore legacy no-cwd receipts and reject blank identifiers, empty revisions, or bad versions', () => {
  const legacy = planEditorDelivery(exportClip,target).note
  assert.equal(editorOffers({...target,entries:[legacy]}).length,1)
  assert.equal(currentEditorVideo(legacy,{...target,entries:[legacy]}),true)
  assert.equal(planEditorDelivery(exportClip,{...target,entries:[legacy]}).kind,'existing')
  assert.deepEqual(undoableExport({...target,entries:[legacy]},legacy.id),legacy)

  const scoped = {...target,cwd:'/proj/a'}
  const legacySaved = {...legacy,revisions:[{...legacy,version:1}]}
  assert.deepEqual(editorOffers({...scoped,entries:[legacy]}),[])
  assert.equal(currentEditorVideo(legacy,{...scoped,entries:[legacy]}),false)
  assert.equal(planEditorDelivery(exportClip,{...scoped,entries:[legacy]}).kind,'conflict')
  assert.equal(undoableExport({...scoped,entries:[legacy]},legacy.id),undefined)
  assert.equal(canPrepareVideo(legacySaved,{...scoped,id:legacySaved.id,works:[legacySaved]}),false)

  const legacyHigh = {...legacy,editorDelivery:{...legacy.editorDelivery,order:5}}
  const nextId = randomUUID()
  const nextClip = {...exportClip,job:nextId,mediaId:'MediaDesk-'+nextId+'.mp4'}
  const written = planEditorDelivery(nextClip,{...scoped,entries:[legacy],removed:[legacyHigh]})
  assert.equal(written.kind,'append')
  assert.equal(written.note.editorDelivery.cwd,'/proj/a')
  assert.equal(written.note.editorDelivery.order,1)
  const scopedState = {...scoped,entries:[legacy,written.note],removed:[legacyHigh]}
  assert.deepEqual(editorOffers(scopedState).map(item=>item.id),[nextId])
  assert.equal(currentEditorVideo(written.note,scopedState),true)
  assert.equal(currentEditorVideo(legacy,scopedState),false)
  assert.deepEqual(editorOffers({...target,entries:[written.note]}),[])
  assert.equal(currentEditorVideo(written.note,{...target,entries:[written.note]}),false)
  assert.deepEqual(editorOffers({...target,cwd:'/proj/b',entries:[written.note]}),[])
  assert.equal(currentEditorVideo(written.note,{...target,cwd:'/proj/b',entries:[written.note]}),false)

  for (const bad of [
    {cwd:''},{cwd:'   '},{session:''},{session:'   '},
    {id:''},{id:'   '},{base:''},{base:'   '},
    {revision:''},{revision:'   '},
    {version:0},{version:-1},{version:1.5},{version:Number.NaN},{version:Number.POSITIVE_INFINITY},
  ]) {
    const invalid = {...scoped,...bad}
    const offer = {...exportClip,id:invalid.id,revision:invalid.revision}
    assert.equal(planEditorDelivery(offer,invalid).kind,'conflict')
  }
  assert.equal(planEditorDelivery({...exportClip,job:undefined},scoped),undefined)
  assert.equal(planEditorDelivery({...exportClip,job:randomUUID(),revision:''},{...scoped,revision:''}),undefined)
})

test('contenteditable hosts, editable descendants, active editing selections, and live textarea values govern preview deferral', () => {
  const host = {
    getAttribute: name => name === 'contenteditable' ? '' : null,
    matches: selector => selector.includes('[contenteditable=""]'),
  }
  const child = { nodeType: 1, closest: () => host, matches: () => false, parentElement: host }
  const island = { getAttribute: name => name === 'contenteditable' ? 'false' : null, matches: () => false, parentElement: host }
  const leaf = { nodeType: 1, closest: () => island, matches: () => false, parentElement: island }
  assert.equal(deferEditorPreview(host),true)
  assert.equal(deferEditorPreview(child),true)
  assert.equal(deferEditorPreview(leaf),false)

  const editingText = { parentElement: child }
  const bodyWithEdit = {
    matches: () => false,
    ownerDocument: { getSelection: () => ({ rangeCount:1, isCollapsed:true, anchorNode:editingText, focusNode:editingText }) },
  }
  assert.equal(deferEditorPreview(bodyWithEdit),true)

  const plainText = { parentElement: { getAttribute: () => null, matches: () => false } }
  const bodyPlain = {
    matches: () => false,
    ownerDocument: { getSelection: () => ({ rangeCount:1, isCollapsed:false, anchorNode:plainText, focusNode:plainText }) },
  }
  assert.equal(deferEditorPreview(bodyPlain),false)

  const emptyComposer = {
    getAttribute: name => name === 'contenteditable' ? '' : null,
    matches: selector => selector === '[data-composer-input]' || selector.includes('[contenteditable=""]'),
    textContent: '',
    value: undefined,
    contains: node => node === emptyComposer,
  }
  emptyComposer.ownerDocument = {
    getSelection: () => ({ rangeCount:1, isCollapsed:true, anchorNode:emptyComposer, focusNode:emptyComposer }),
  }
  assert.equal(deferEditorPreview(emptyComposer),false)

  const textarea = (value, defaultValue = '') => ({
    matches: selector => selector === '[data-composer-input]' || selector.includes('textarea'),
    value,
    defaultValue,
    textContent: defaultValue,
  })
  assert.equal(deferEditorPreview(textarea('','旧默认内容')),false)
  assert.equal(deferEditorPreview(textarea('实时输入','')),true)
  assert.equal(deferEditorPreview(null,true),true)
})

test('undo refuses duplicate entry ids and saved works without conflating removed drafts or hiding history', () => {
  const first = planEditorDelivery(exportClip,target).note
  const edited = {...first,body:'人工润色'}
  assert.deepEqual(undoableExport({...target,entries:[first]},first.id),first)
  assert.equal(undoableExport({...target,entries:[first,edited]},first.id),undefined)
  assert.equal(undoableExport({...target,entries:[edited,first]},first.id),undefined)

  const saved = {...first,revisions:[{...first,version:1}]}
  assert.equal(undoableExport({...target,entries:[first],works:[saved]},first.id),undefined)
  assert.deepEqual(undoableExport({...target,entries:[first],removed:[first]},first.id),first)
  assert.equal(planEditorDelivery(exportClip,{...target,works:[saved],removed:[first]}).kind,'existing')
  assert.equal(currentEditorVideo(saved,{...target,works:[saved],removed:[first]}),true)
  assert.equal(canPrepareVideo(saved,{...target,id:saved.id,works:[saved],removed:[first]}),true)
  assert.equal(planEditorDelivery(exportClip,{...target,removed:[first]}).kind,'conflict')

  const secondId = randomUUID()
  const second = planEditorDelivery({...exportClip,job:secondId,mediaId:'MediaDesk-'+secondId+'.mp4'},
    {...target,entries:[first]}).note
  assert.equal(undoableExport({...target,entries:[first,second]},first.id),undefined)
  assert.deepEqual(undoableExport({...target,entries:[first,second]},second.id),second)
  assert.deepEqual(editorOffers({...target,entries:[first,second]}).map(item=>item.id),[secondId,job])
  assert.equal(undoableExport({...target,entries:[first],removed:[second]},first.id),undefined)
  assert.deepEqual(editorOffers({...target,entries:[first],removed:[second]}).map(item=>item.id),[job])
})
