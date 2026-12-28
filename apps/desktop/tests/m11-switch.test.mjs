import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, symlink, rm, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projects } from '../src/studio-projects.ts'
import { ProjectWindows } from '../src/studio-windows.ts'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'm11-warm-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = projects(root)
  async function used(name, timestamp) {
    const row = store.create(name)
    await mkdir(join(row.home, 'harness', 'profiles', 'desktop'), { recursive: true })
    const local = join(row.home, 'Local Storage')
    await mkdir(local)
    await utimes(local, timestamp, timestamp)
    return row
  }
  return { root, store, used }
}

for (const restoreDefault of [true, false]) {
  test('first switch reuses one startup per project, default=' + restoreDefault, async t => {
    const { root, store, used } = await fixture(t)
    await used('Older', 1)
    const a = await used('A', 3)
    const b = await used('B', 2)
    store.remember(a.id)
    store.remember(b.id)
    if (restoreDefault) store.remember('default')
    const reopened = projects(root)
    const last = reopened.restore()
    const waiting = Promise.withResolvers()
    const shown = [], opened = []
    const pool = new ProjectWindows('default', 'default', async id => {
      opened.push(id)
      if (id === a.id) await waiting.promise
      return id
    }, (_, next) => shown.push(next))
    const restoring = pool.select(last)
    const warm = reopened.warmProjects(last)
    const preparing = warm.map(id => pool.prepare(id))
    await restoring
    assert.deepEqual(opened, [b.id, a.id])
    assert.equal(pool.current, last)
    const click = pool.select(a.id)
    await pool.select(last)
    waiting.resolve()
    await Promise.all([click, ...preparing])
    assert.equal(pool.current, last)
    assert.ok(!shown.includes(a.id))
    await pool.select(a.id)
    assert.equal(pool.current, a.id)
    assert.deepEqual(opened, [b.id, a.id])
  })
}

test('a never-opened project, linked storage, removed project and nested profile do not prewarm', async t => {
  const { root, store, used } = await fixture(t)
  const real = await used('Real', 3)
  store.create('Empty')
  const linked = store.create('Linked')
  await symlink(join(real.home, 'harness'), join(linked.home, 'harness'))
  await mkdir(join(linked.home, 'Local Storage'))
  store.remember(real.id)
  store.remember('default')
  assert.deepEqual(projects(root).warmProjects(), [real.id])
  assert.deepEqual(projects(real.home).warmProjects(), [])
  await rm(real.home, { recursive: true })
  assert.deepEqual(projects(root).warmProjects(), [])
})
