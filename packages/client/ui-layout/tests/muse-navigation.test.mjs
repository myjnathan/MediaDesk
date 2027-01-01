/** Run with Node 24 --experimental-transform-types from the repository. */
import assert from 'node:assert/strict'
import test from 'node:test'

const { LayoutController } = await import(new URL('../src/client/service.ts', import.meta.url))

test('M5.2 keeps the original layout behavior in the browser', () => {
  const actions = []
  const layout = new LayoutController({ selectPanel: id => actions.push(id), toggleSidebar: () => actions.push('left') }, () => true, {})
  layout.selectPanel('plugins')
  layout.toggleSidebar()
  assert.deepEqual(actions, ['plugins', 'left'])
})

test('M5.2 routes legacy plugin, schedule and sidebar navigation without leaving the conversation', t => {
  const view = new EventTarget()
  view.mediaDeskPreview = true
  globalThis.window = view
  t.after(() => { delete globalThis.window })
  const actions = []
  const native = []
  const layout = new LayoutController({
    selectPanel: id => native.push(id),
    toggleSidebar: () => native.push('sidebar'),
    openRightbar: (track, fullscreen) => native.push(['right', track, fullscreen]),
  }, () => true, {})
  for (const type of ['history', 'extensions', 'tasks']) {
    view.addEventListener('mediadesk:' + type, e => actions.push([type, e.detail]))
  }
  layout.selectPanel('plugins')
  layout.selectPanel('schedules')
  layout.toggleSidebar()
  assert.deepEqual(actions, [['extensions', 'suites'], ['tasks', null], ['history', null]])
  assert.deepEqual(native, [])
  // The editor now also hosts the native file pane. Only an explicit call may open it.
  layout.openRightbar(true, false)
  assert.deepEqual(native, [['right', true, false]])
  layout.selectPanel(null)
  assert.deepEqual(native, [['right', true, false], null])
})
