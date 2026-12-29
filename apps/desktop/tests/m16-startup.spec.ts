/** An explicit selection owns the foreground. Only unused time can start additional Hosts. */
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectWindows } from '../src/studio-windows.ts'

afterEach(() => { vi.useRealTimers() })

it('keeps the restored editor in front while the default editor boots and allows a newer choice', async () => {
  const mounted = Promise.withResolvers<undefined>()
  const shown: string[] = []
  const pool = new ProjectWindows('root', 'root', async id => id, (_, next) => { shown.push(next) }, mounted.promise)
  await pool.select('restore')
  const back = pool.select('root')
  await Promise.resolve()
  expect(pool.current).toBe('restore')
  await pool.select('another')
  mounted.resolve(undefined)
  await expect(back).resolves.toBe(false)
  expect(shown).toEqual(['restore', 'another'])
  await pool.select('root')
  expect(pool.current).toBe('root')
})

it('suspends warmup across foreground requests and never starts two speculative Hosts together', async () => {
  vi.useFakeTimers()
  const first = Promise.withResolvers<string>()
  const second = Promise.withResolvers<string>()
  const open = vi.fn(async (id: string) => {
    if (id === 'selected') return first.promise
    if (id === 'recent') return second.promise
    return id
  })
  const pool = new ProjectWindows('root', 'root', open, vi.fn())
  pool.warmWhenIdle(['recent', 'older'])
  await vi.advanceTimersByTimeAsync(100)
  expect(open).not.toHaveBeenCalled()
  const selecting = pool.select('selected')
  await vi.runOnlyPendingTimersAsync()
  expect(open).toHaveBeenCalledExactlyOnceWith('selected')
  first.resolve('selected')
  await selecting
  await vi.runOnlyPendingTimersAsync()
  expect(open.mock.calls.flat()).toEqual(['selected', 'recent'])
  const recent = pool.select('recent')
  await vi.runOnlyPendingTimersAsync()
  expect(open).toHaveBeenCalledTimes(2)
  second.resolve('recent')
  await recent
  expect(pool.current).toBe('recent')
  await pool.drain()
  await vi.runAllTimersAsync()
  expect(open).toHaveBeenCalledTimes(2)
})

it('a failed warmup never takes focus and permits explicit retry', async () => {
  vi.useFakeTimers()
  const open = vi.fn(async (id: string) => id).mockRejectedValueOnce(Error('unavailable'))
  const pool = new ProjectWindows('root', 'root', open, vi.fn())
  pool.warmWhenIdle(['recent'])
  await vi.runAllTimersAsync()
  expect(open).toHaveBeenCalledOnce()
  expect(pool.current).toBe('root')
  await expect(pool.select('recent')).resolves.toBe(true)
  expect(open).toHaveBeenCalledTimes(2)
})
