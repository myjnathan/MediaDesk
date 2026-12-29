import { expect, it, vi } from 'vitest'
import { connectDesktopWelcome } from '../src/welcome-backend.ts'

it('only invokes authenticated workspace initialization with an empty payload and a deadline',async()=>{
  const send=vi.fn(async (_url:string,init?: RequestInit)=>{
    const request=JSON.parse(String(init?.body)) as { rpcId:string }
    return Response.json({ type:'server-response',rpcId:request.rpcId,result:{ ok:true } })
  })
  const backend=connectDesktopWelcome('http://127.0.0.1:3123/', 'fixture=private',send)
  await backend.initializeWorkspace()
  expect(send).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:3123/api/workspace/initializeDefault',expect.objectContaining({
    method:'POST',redirect:'error',signal:expect.any(AbortSignal),headers:{ 'content-type':'application/json',cookie:'fixture=private' },
  }))
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
    type:'client-request',rpcId:expect.any(String),method:'workspace/initializeDefault',payload:{ args:{} },
  })
})

it('skips pre-initialization without authentication',async()=>{
  const send=vi.fn()
  await connectDesktopWelcome('http://127.0.0.1:3123/', '',send).initializeWorkspace()
  expect(send).not.toHaveBeenCalled()
})

it('only treats ENOENT as new and skips restarts, dangling links and inconclusive profile probes',async()=>{
  const { mkdtemp, mkdir, rm, symlink, writeFile }=await import('node:fs/promises')
  const { tmpdir }=await import('node:os')
  const { join }=await import('node:path')
  const { absentStudioProfile }=await import('../src/studio-projects.ts')
  const root=await mkdtemp(join(tmpdir(),'alca-workspace-'))
  try {
    const profile=join(root,'profile')
    expect(await absentStudioProfile(profile)).toBe(true)
    await mkdir(profile)
    expect(await absentStudioProfile(profile)).toBe(false)
    await symlink(join(root,'missing'),join(root,'link'))
    expect(await absentStudioProfile(join(root,'link'))).toBe(false)
    await writeFile(join(root,'file'),'file')
    expect(await absentStudioProfile(join(root,'file','profile'))).toBe(false)
  } finally { await rm(root,{ recursive:true,force:true }) }
})
