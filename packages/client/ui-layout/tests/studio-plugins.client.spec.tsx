// @vitest-environment jsdom
/** Local plugin changes must leave the running profile visible until restart. */
import { afterEach, onTestFinished, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { ExtensionCenter } from '../src/client/ExtensionCenter.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('distinguishes a pending disable from the current enabled state in the extension center', async () => {
  const proto = HTMLDialogElement.prototype
  const previous = { showModal:proto.showModal, close:proto.close }
  Object.assign(proto, {
    showModal(this: HTMLDialogElement) { this.setAttribute('open','') },
    close(this: HTMLDialogElement) { this.removeAttribute('open') },
  })
  onTestFinished(() => { cleanup(); Object.assign(proto, previous) })
  const plugin = { name:'alca-example', enabled:true, source:'本地文件夹', version:'1.0.0' }
  const bridge = vi.fn(async ({ op }: { op:string }) => op === 'list'
    ? { ok:true, skills:[], suites:[], connectors:[], plugins:[plugin] }
    : { ok:true, pending:'待停用 alca-example' })
  vi.stubGlobal('mediaDeskExtensions', bridge)
  const view = render(<ExtensionCenter/>)
  fireEvent(window, new CustomEvent('mediadesk:extensions', { detail:'plugins' }))
  const modal = within(view.getByRole('dialog', { name:'扩展中心' }))
  expect(await modal.findByRole('button',{ name:'安装本地插件' })).toBeTruthy()
  fireEvent.click(await modal.findByRole('button',{ name:plugin.name }))
  fireEvent.click(modal.getByRole('button',{ name:'停用插件' }))
  expect(await modal.findByText(/待停用 alca-example/)).toBeTruthy()
  expect(modal.getByText(/本地文件夹 · 已启用/)).toBeTruthy()
  expect(bridge).toHaveBeenLastCalledWith({ op:'plugin', action:'disable', id:plugin.name })
})
