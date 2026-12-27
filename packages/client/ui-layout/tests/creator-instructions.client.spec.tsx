// @vitest-environment jsdom
/** Local skills are inactive until reviewed, saving and enabling are distinct. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { CreatorSettings } from '../src/client/CreatorSettings.tsx'

afterEach(() => { cleanup(); localStorage.clear() })

it('adds a locally editable instruction without running it or activating it by default', () => {
  const view = render(<CreatorSettings page="skills" />)
  const button = (name: string) => view.getByRole('button', { name })
  fireEvent.click(button('新建个人技能'))
  fireEvent.change(view.getByLabelText('技能名称'), { target: { value: '发布前检查' } })
  fireEvent.change(view.getByLabelText('写作指令'), { target: { value: '提取三个小标题。' } })
  fireEvent.click(button('保存个人技能'))
  expect(view.getByRole('alert').textContent).toContain('重名')
  fireEvent.change(view.getByLabelText('技能名称'), { target: { value: '小标题' } })
  fireEvent.click(button('保存个人技能'))
  fireEvent.click(button('启用小标题'))
  expect(button('停用小标题')).toBeTruthy()
  fireEvent.click(button('编辑小标题'))
  fireEvent.change(view.getByLabelText('写作指令'), { target: { value: '提取两个小标题。' } })
  fireEvent.click(button('保存个人技能'))
  expect(button('启用小标题')).toBeTruthy()
  fireEvent.click(button('编辑小标题'))
  fireEvent.click(button('删除个人技能'))
  fireEvent.click(button('确认移除技能'))
  expect(view.queryByText('小标题')).toBeNull()
})

it('parses only the selected Markdown text and traverses no declared resources', async () => {
  const { readInstruction } = await import('../src/client/creator-instructions.ts')
  const decode = (source: string, name = 'SKILL.md') => readInstruction(name, new TextEncoder().encode(source).buffer)
  expect(decode('---\r\nname: "雨声"\r\ndescription: 片头\r\ntools: [shell]\r\n---\r\n正文'))
    .toMatchObject({ name: '雨声', about: '片头', text: '正文', enabled: false })
  expect(decode('# 选题\n正文').name).toBe('选题')
  expect(() => decode('a', 'a.zip')).toThrow()
  expect(() => decode('---\ntitle: abc')).toThrow()
  expect(() => decode('x'.repeat(8001))).toThrow()
  expect(() => decode('abc\u202e.md')).toThrow()
  expect(() => readInstruction('skill.md', new Uint8Array([255]).buffer)).toThrow()
})

it('holds dependent kits even if a new skill reuses the removed name', async () => {
  const { missing, resolveTool, withKit } = await import('../src/client/creator-tools.ts')
  const { readInstruction } = await import('../src/client/creator-instructions.ts')
  const step = readInstruction('选题.md', new TextEncoder().encode('结合天气写一篇。').buffer)
  const kit = { id: 'rain', name: '下雨', steps: ['idea'] as ['idea'], enabled: true, personal: step.id }
  const state = { kits: [kit], pinned: [], disabled: [], examples: false, personal: [step] }
  expect(missing(state, kit)).toEqual(['选题'])
  expect(resolveTool(state, step.id)).toBeUndefined()
  step.enabled = true
  expect(resolveTool(state, kit.id)?.personal?.text).toBe(step.text)
  expect(resolveTool(state, step.id)?.personal?.text).toBe(step.text)
  step.id = 'local-' + randomUUID()
  expect(missing(state, kit)).toEqual(['已移除的个人技能'])
  expect(resolveTool(state, kit.id)).toBeUndefined()
  expect(() => withKit(state, kit)).toThrow()
})

it('keeps creator settings inside the studio even if the native manager is registered', async () => {
  const { CreatorContext } = await import('../src/client/StudioCompanion.tsx')
  const value = { layout: { renderSlot: () => <button>插件市场详情</button> } }
  const view = render(<CreatorContext.Provider value={value as never}>
    <CreatorSettings page="connectors" close={() => {}} />
  </CreatorContext.Provider>)
  expect(view.queryByRole('button', { name: '插件市场详情' })).toBeNull()
  fireEvent.click(view.getByRole('button', { name: '连接示例资料库' }))
  fireEvent.click(view.getByRole('button', { name: '取消' }))
  expect(view.queryByRole('button', { name: '断开示例资料库' })).toBeNull()
  expect(localStorage.getItem('mediadesk.creator-tools.v1')).toBeNull()
})
