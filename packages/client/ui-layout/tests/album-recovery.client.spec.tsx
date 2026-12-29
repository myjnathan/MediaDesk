// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Album } from '../src/client/MediaPreview.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('recovers the same album after a transient read failure without showing sample pictures', async () => {
  let ready = false
  vi.stubGlobal('mediaDeskMedia', async () => ready ? { ok: true, bytes: new Uint8Array([1]) } : { ok: false })
  vi.stubGlobal('URL', class extends URL {
    static override createObjectURL() { return 'blob:restored' }
    static override revokeObjectURL() {}
  })
  const pictures = [{ file: 'cover.png' }, { file: 'page.png' }]
  const ui = render(<Album pictures={pictures} pick={vi.fn()} index={0} enlarge={vi.fn()} />)
  await ui.findByRole('alert')
  expect(ui.container.querySelector('img')).toBeNull()
  ready = true
  fireEvent.click(ui.getByRole('button', { name: '重新加载配图' }))
  await waitFor(() => expect(ui.container.querySelectorAll('img')).toHaveLength(3))
  expect(ui.getByAltText('作品配图').getAttribute('src')).toBe('blob:restored')
  expect(ui.queryByRole('alert')).toBeNull()
})

it('reveals the selected thumbnail inside its own strip after restoring an editor', async () => {
  const { MediaAdjustment } = await import('../src/client/MediaAdjustment.tsx')
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement) {
    const last = this.getAttribute('aria-label') === '第 9 张配图'
    return new DOMRect(last ? 540 - (this.parentElement?.scrollLeft ?? 0) : 100,0,last ? 49 : 440,60)
  })
  const state = { enabled:true } as Parameters<typeof MediaAdjustment>[0]['state']
  const ui = render(<MediaAdjustment state={state} files={Array.from({ length:9 },(_,i)=>i+'.png')}
    index={8} title="" setTitle={vi.fn()} large={false} enlarge={vi.fn()} pick={vi.fn()}
    edit={undefined} remove={undefined} move={vi.fn()} sample={false} />)
  expect(ui.getByText('正在读取素材…')).toBeTruthy()
  expect(ui.queryByText('9 / 9')).toBeNull()
  const selected = ui.getByRole('button',{ name:'第 9 张配图' })
  expect(selected.parentElement?.scrollLeft).toBe(49)
})
