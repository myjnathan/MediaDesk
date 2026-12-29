/** The selected studio owns startup capacity until the next quiet interval. */
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectWindows } from '../src/studio-windows.ts'

afterEach(() => { vi.useRealTimers() })

it('M17 defers the initial Host across cold requests, including staged input, until a quiet interval', async () => {
  vi.useFakeTimers()
  const opening = Promise.withResolvers<string>()
  const start = vi.fn()
  const pool = new ProjectWindows('root', 'root', async id => id === 'next' ? opening.promise : id, vi.fn(), Promise.resolve())
  await pool.select('restored')
  const idle = pool.waitForInitialLaunch().then(start)
  await vi.advanceTimersByTimeAsync(2500)
  const request = pool.stage('next')
  await vi.advanceTimersByTimeAsync(7000)
  expect(start).not.toHaveBeenCalled()
  opening.resolve('next')
  const ticket = await request
  await vi.advanceTimersByTimeAsync(7000)
  expect(start).not.toHaveBeenCalled()
  expect(pool.activate('next', ticket)).toBe(true)
  await vi.advanceTimersByTimeAsync(5000)
  await idle
  expect(start).toHaveBeenCalledOnce()
  expect(pool.current).toBe('next')
  const back = await pool.stage('root')
  expect(pool.activate('root', back)).toBe(true)
  await pool.select('restored')
  await pool.select('root')
  expect(pool.current).toBe('root')
  expect(start).toHaveBeenCalledOnce()
})

it('M17 explicit return wakes the default Host immediately without bypassing mount or stealing newer focus', async () => {
  vi.useFakeTimers()
  const mounted = Promise.withResolvers<undefined>()
  const pool = new ProjectWindows('root', 'root', async id => id, vi.fn(), mounted.promise)
  await pool.select('restored')
  const started = vi.fn()
  const startup = pool.waitForInitialLaunch().then(started)
  const back = pool.stage('root')
  await vi.advanceTimersByTimeAsync(0)
  expect(started).toHaveBeenCalledOnce()
  expect(pool.current).toBe('restored')
  await pool.select('other')
  mounted.resolve(undefined)
  await expect(back).resolves.toBe(0)
  await startup
  expect(pool.current).toBe('other')
  await pool.select('root')
  expect(pool.current).toBe('root')
})

it('M17 drains deferred startup on quit even while its idle timer is suspended', async () => {
  vi.useFakeTimers()
  const pool = new ProjectWindows('root', 'root', async id => id, vi.fn(), Promise.resolve())
  await pool.select('restored')
  const idle = pool.waitForInitialLaunch()
  await pool.stage('next')
  await pool.drain()
  await idle
  expect(vi.getTimerCount()).toBe(0)
})
