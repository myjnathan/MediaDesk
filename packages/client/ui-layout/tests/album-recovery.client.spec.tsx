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
