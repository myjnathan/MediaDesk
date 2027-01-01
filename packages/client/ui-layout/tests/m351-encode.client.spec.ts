import { expect,it } from 'vitest'
import { encodeSlot } from '../src/client/encode-slot.ts'

it('M35.1 skips a cancelled waiter, serializes encodes and releases after failure',async()=>{
  const order:string[]=[]
  const active=new AbortController(),waiting=new AbortController()
  let finish=()=>{}
  const hold=new Promise<void>(resolve=>{finish=resolve})
  const a=encodeSlot(active.signal,async()=>{
    order.push('first')
    await hold
    throw Error('codec failed')
  })
  const b=encodeSlot(waiting.signal,async()=>order.push('cancelled'))
  const c=encodeSlot(active.signal,async()=>order.push('last'))
  waiting.abort()
  await expect(b).rejects.toHaveProperty('name','AbortError')
  expect(order).toEqual(['first'])
  finish()
  await expect(a).rejects.toThrow('codec failed')
  await c
  expect(order).toEqual(['first','last'])
})
