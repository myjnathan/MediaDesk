// @vitest-environment jsdom
/** Studio actions must remain in the authoring window. */
import { afterEach, expect, it, vi } from 'vitest'
import { ExtensionCenter } from '../src/client/ExtensionCenter.tsx'
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { CreatorContext } from '../src/client/StudioCompanion.tsx'

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

function openCenter(body='风吹过。花开了。雪落下。') {
  const opened: string[] = []
  const staged: string[] = []
  const payloads: object[] = []
  // The DOM test environment has no top layer. The Electron smoke test covers focus and Escape.
  class PreviewDialog extends HTMLDialogElement {
    override showModal() { this.setAttribute('open', '') }
    override close() { this.removeAttribute('open') }
  }
  const dialog = document.createElement('dialog')
  const proto = Object.getPrototypeOf(dialog)
  const methods = { showModal: proto.showModal, close: proto.close }
  Object.assign(proto, { showModal: PreviewDialog.prototype.showModal, close: PreviewDialog.prototype.close })
  const work = { id: 'x', channel: '小红书', revisions: [{ version: 2, title: '在路上', body, tags: '#记录' }] }
  const value = { work, pages: ['一'], scope: 'x-2', layout: { renderSlot: (slot: string, props: { label: string; prompt: string; completed: (ok: boolean) => void }) => {
    if (slot === 'shell.extensions') return <span>本机组件状态</span>
    if (slot !== 'shell.prompt') throw Error('Unexpected shell action')
    return <button type="button" disabled={!props.prompt} onClick={() => { staged.push(props.prompt); props.completed(true) }}>{props.label}</button>
  } } }
  vi.stubGlobal('mediaDeskExtensions', async (payload: { op: string; id?: string; query?: string }) => {
    payloads.push(payload)
    if (payload.op === 'list') return { ok: true,
      skills: [{id:'docx',name:'Word 文档',description:'导出副本'}, {id:'facts',name:'数字复核',description:'核对差异'}],
      suites: [{id:'documents',name:'文档与数据',description:'本地',skillIds:['docx','facts']}],
      connectors: ['local','github','files','feishu','dingtalk'].map((id,i)=>({id,name:['项目资料','GitHub','自选资料源','飞书','钉钉'][i],description:'只读',status:i===4?'未提供':'待授权'})),
    }
    if (payload.op === 'export') return {ok:true,file:'MediaDesk-test.docx'}
    if (payload.op === 'query' && payload.id === 'local') return { ok: true, text: '日出照片 · 06:15' }
    return { ok: false, error: '尚未接入' }
  })
  const view = render(<CreatorContext.Provider value={value as never}>
    <input aria-label="草稿" defaultValue="风很大" />
    <ExtensionCenter onOpenArtifact={file=>{opened.push(file)}}/>
  </CreatorContext.Provider>)
  fireEvent(window, new CustomEvent('mediadesk:extensions', { detail: 'home' }))
  const modal = within(view.getByRole('dialog', { name: '扩展中心' }))
  const click = async (name: string) => { fireEvent.click(await modal.findByRole('button', { name })) }
  return { opened, modal, staged, payloads, click, view, restore: () => { cleanup(); Object.assign(proto, methods); vi.unstubAllGlobals() } }
}

it('previews a saved revision, stages once and returns to the unsent draft', async () => {
  const { modal, staged, click, view, restore } = openCenter()
  try {
    await click('技能')
    await click('精简配文')
    await click('试用这项工具')
    expect(modal.getByText('风吹过。 雪落下。')).toBeTruthy()
    expect(staged).toEqual([])
    await click('加入对话')
    await click('加入对话')
    expect(staged).toHaveLength(1)
    expect(staged[0]).toContain('请按顺序精简配文')
    await click('关闭扩展中心')
    expect(view.queryByRole('dialog')).toBeNull()
    expect(view.getByDisplayValue('风很大')).toBeTruthy()
  } finally { restore() }
})

it('E01/E02 exports from the saved version after review without staging', async () => {
  const {opened,modal,payloads,click,restore,staged}=openCenter()
  try {
    await click('套件')
    await click('文档与数据')
    await click('Word 文档')
    fireEvent.change(modal.getByLabelText('文档正文'),{target:{value:'潮线离岸 17 米。'}})
    await click('核对改动')
    await click('导出 Word 副本')
    expect(await modal.findByText('MediaDesk-test.docx')).toBeTruthy()
    await click('在右侧预览')
    expect(opened).toEqual(['MediaDesk-test.docx'])
    expect(payloads.at(-1)).toMatchObject({op:'export',id:'docx',body:'潮线离岸 17 米。'})
    expect(staged).toEqual([])
  } finally { restore() }
})
it('E03/E04 retains the project and public lookup even for users who disabled the retired adapter',async()=>{
  localStorage.setItem('mediadesk.creator-tools.v1', JSON.stringify({kits:[],disabled:[],pinned:[],examples:false,lobsterDisabled:true}))
  const {modal,payloads,click,restore,staged}=openCenter()
  try {
    await click('连接器')
    await click('GitHub')
    await click('拒绝')
    expect(payloads).toEqual([{op:'list'}])
    await click('项目资料')
    await click('允许本次只读查询')
    fireEvent.change(modal.getByLabelText('副本关键词'),{target:{value:'日出'}})
    await click('搜索副本')
    expect(await modal.findByText('日出照片 · 06:15')).toBeTruthy()
    expect(staged).toEqual([])
    await click('断开本次连接')
    expect(modal.queryByText('日出照片 · 06:15')).toBeNull()
    expect(modal.queryByText('引用到草稿')).toBeNull()
  } finally {restore()}
})
it('E05 identifies both source line numbers and changed values before a user can cite them',async()=>{
  const {modal,click,restore,staged}=openCenter()
  try {
    await click('技能')
    await click('数字复核')
    fireEvent.change(modal.getByLabelText('来源原文'),{target:{value:'测绘记录\n离岸 17 米'}})
    fireEvent.change(modal.getByLabelText('待核对文稿'),{target:{value:'离岸 27 米'}})
    await click('比较数字')
    const result=modal.getByLabelText('数字差异').textContent
    expect(result).toMatch(/来源.*第 2 行.*17 米/)
    expect(result).toMatch(/文稿.*第 1 行.*27 米/)
    expect(staged).toEqual([])
  } finally {restore()}
})
it('E06 protects middle numeric sentences in the actual modal and exposes the omitted lines',async()=>{
  const {modal,click,restore,staged}=openCenter('日出。潮线离岸 17 米。风轻。日落。')
  try {
    await click('技能')
    await click('精简配文')
    await click('试用这项工具')
    expect(modal.getByText('日出。 潮线离岸 17 米。 日落。')).toBeTruthy()
    expect(modal.getByText('风轻。')).toBeTruthy()
    expect(staged).toEqual([])
  } finally {restore()}
})
it('E05 adds a comparison only when confirmed, and cancel leaves the composer unchanged',async()=>{
  const {modal,click,restore,staged}=openCenter()
  try {
    await click('技能')
    await click('数字复核')
    fireEvent.change(modal.getByLabelText('来源原文'),{target:{value:'离岸 17 米'}})
    fireEvent.change(modal.getByLabelText('待核对文稿'),{target:{value:'离岸 27 米'}})
    await click('比较数字')
    await click('引用核对结果')
    expect(staged).toEqual([])
    await click('返回修改')
    expect(staged).toEqual([])
    await click('引用核对结果')
    await click('确认加入草稿')
    expect(staged).toHaveLength(1)
    expect(staged[0]).toMatch(/17 米[\s\S]*27 米/)
  } finally {restore()}
})
