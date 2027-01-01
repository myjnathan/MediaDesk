// @vitest-environment jsdom
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useRenumber } from '../src/client/Renumber.tsx'
import { verifyCards,reprint } from '../src/client/card-edit.ts'

vi.mock('../src/client/card-edit.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/client/card-edit.ts')>(),
  reprint: vi.fn(), verifyCards: vi.fn(), snapshotCards: async (files:string[]) => files.map(name => ({ name,hash })),
}))
afterEach(()=>{ cleanup();localStorage.clear() })
const file=(i:number)=>'MediaDesk-00000000-0000-0000-0000-00000000000'+String(i)+'.png'
const hash='alca.card.v1:'+'f'.repeat(64)
const old = ['a.png','b.png']
const next = [file(3),file(4)]
const rows = (files:string[]) => files.map(name => ({ name, hash }))
function start(owner='') {
  const staged = Promise.withResolvers<Awaited<ReturnType<typeof reprint>>>()
  vi.mocked(reprint).mockReturnValueOnce(staged.promise)
  const write = vi.fn()
  let live = 0
  function Panel({ n, files, scope }: { n:number; files:string[]; scope:string }) {
    // Like Studio.writeMedia, commit the new media with the batch history in the same render.
    const [adopted,set]=useState<string[]>()
    const active=adopted??files
    const batch = useRenumber({ owner,scope, files:active, position:0, id:'draft', revision:active.join(), enabled:true,
      current:()=>live===n, write:(media)=>{write(n,media);set(media)} })
    return <><button onClick={()=>batch.dispatch({ area:'media',action:'update',id:'draft',mediaId:'a.png',
      revision:files.join(),instruction:'整组重排替换2张知识卡' })}>重排</button>{batch.controls}</>
  }
  const ui=render(<Panel n={0} files={old} scope="one"/>)
  fireEvent.click(screen.getByText('重排'))
  const typeAgain=()=>{live++;ui.rerender(<Panel n={live} files={old} scope="one"/>)}
  return { write, typeAgain, finish:async(files=old,scope='one')=>{
    live++
    ui.rerender(<Panel n={live} files={files} scope={scope}/>)
    await act(async()=>{staged.resolve({ prior:rows(old),next:rows(next) })})
  } }
}
it('uses the latest body when the exact ordered images survive a text edit',async()=>{
  const t=start()
  await t.finish()
  expect(t.write.mock.calls).toEqual([[1,next]])
})
it('offers a conflicting set separately and restores the manual set on undo',async()=>{
  const t=start(), manual=['b.png','a.png']
  await t.finish(manual)
  expect(t.write).not.toHaveBeenCalled()
  await act(async()=>{fireEvent.click(screen.getByText('采用小雀候选'))})
  expect(t.write.mock.calls).toEqual([[1,next]])
  t.typeAgain()
  await act(async()=>{fireEvent.click(screen.getByText('撤销重排'))})
  expect(t.write.mock.calls).toEqual([[1,next],[2,manual]])
  await act(async()=>{fireEvent.click(screen.getByText('重做重排'))})
  expect(t.write.mock.calls).toEqual([[1,next],[2,manual],[2,next]])
})
it('rejects an old editor or a cancelled render even with identical files',async()=>{
  const t=start()
  await t.finish(old,'two')
  expect(t.write).not.toHaveBeenCalled()
  cleanup()
  const b=start()
  fireEvent.click(screen.getByText('取消重排'))
  await b.finish()
  expect(b.write).not.toHaveBeenCalled()
})

it('a cancelled batch cannot overwrite a later batch finishing first',async()=>{
  const t=start()
  fireEvent.click(screen.getByText('取消重排'))
  const freshest=['g.png','h.png']
  vi.mocked(reprint).mockResolvedValueOnce({ prior:rows(old),next:rows(freshest) })
  await act(async()=>{fireEvent.click(screen.getByText('重排'))})
  await t.finish()
  expect(t.write.mock.calls).toEqual([[0,freshest]])
})
it('rechecks both groups in a new session and retires a dismissed candidate',async()=>{
  const manual=[file(2),file(1)]
  const test=start('lake')
  await test.finish(manual)
  cleanup()
  function Restore({ owner }:{ owner:string }){
    return useRenumber({ owner,scope:'two',files:manual,id:'draft',revision:'fresh',position:1,
      enabled:true,current:()=>true,write:test.write }).controls
  }
  const ui=render(<Restore owner="other"/>)
  expect(screen.queryByText('采用小雀候选')).toBeNull()
  vi.mocked(verifyCards).mockRejectedValueOnce(Error())
  ui.rerender(<Restore owner="lake"/>)
  expect(await screen.findByText(/候选素材无法核实/)).toBeTruthy()
  expect(screen.queryByText('采用小雀候选')).toBeNull()
  cleanup()
  render(<Restore owner="lake"/>)
  await screen.findByText('采用小雀候选')
  expect(vi.mocked(verifyCards).mock.calls.at(-1)?.[0]).toEqual(rows([...manual,...next]))
  fireEvent.click(screen.getByText('保留手改'))
  cleanup()
  await act(async()=>{render(<Restore owner="lake"/>)})
  expect(screen.queryByText('采用小雀候选')).toBeNull()
  expect(test.write).not.toHaveBeenCalled()
})
