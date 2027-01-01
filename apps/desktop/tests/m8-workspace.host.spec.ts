import { join } from 'node:path'
import { realpath, mkdir, writeFile, symlink } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { expect, it, onTestFinished } from 'vitest'
import { openWorkspace, signal } from '../../../packages/api/workspace-files/tests/harness.ts'
import { localDragResource } from '../../desktop-host/src/file-drag.ts'
import { processMedia } from '../src/studio-media.ts'

it('loads 8 different PNGs in an old session outside Studio through the actual workspace service and desktop Host',async()=>{
  const f=await openWorkspace('m8-old-')
  onTestFinished(()=>f.dispose())
  const cwd=await realpath(f.workspace)
  const outside=await realpath(f.outside)
  const sessionId=f.scope.sessionId
  const exportsRoot=join(outside,'Studio','Exports')
  const name='小红书发布包.zip'
  await mkdir(join(cwd,'cards'))
  const files=Array.from({ length:8 },(_,index)=>'0'+(index+1)+'.png')
  execFileSync('python3',['-c',[
    'import zipfile, struct, zlib, sys',
    'def field(number):return struct.pack(">I",number)',
    'def chunk(kind,data):return field(len(data))+kind+data+field(zlib.crc32(kind+data))',
    'def png(i):return bytes.fromhex("89504e470d0a1a0a")+chunk(b"IHDR",field(1)+field(1)+bytes([8,2,0,0,0]))+chunk(b"IDAT",zlib.compress(bytes([0,i*20,10,123])))+chunk(b"IEND",b"")',
    'with zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED) as album:',
    ' for i in range(8,0,-1):',
    '  path="cards/%02d.png"%i',
    '  with open(path,"wb") as f:f.write(png(i))',
    '  album.write(path)',
    ' album.writestr("封面总览.png",png(0))',
    ' album.writestr("标题.txt","标题")',
    ' album.writestr("正文.md","正文")',
  ].join('\n'),name],{ cwd })
  await writeFile(join(outside,name),'cross-session')
  await symlink(outside,join(cwd,'outside-link'))
  f.ctx.provide('sessionPersistence',{ stat:async (id:string)=>{
    if(id===sessionId) return { header:{ cwd }, eventCount:0 }
    if(id==='other') return { header:{ cwd:outside }, eventCount:0 }
    return undefined
  } } as never)
  const service=f.endpoint()
  const scope=await service.scopeOf(sessionId)
  expect(scope?.roots).toEqual([{host:{kind:'local'},rootDir:cwd}])
  if (!scope) throw Error('session missing')
  expect((await service.list(scope,{path:join(cwd,'cards')},signal())).entries.map(file=>file.name)).toEqual(files)
  const preview=async (path:string,id:string=sessionId) => processMedia({ op:'preview',sessionId:id,cwd,path },
    exportsRoot,undefined,undefined,address=>localDragResource(f.ctx,address))
  for (const bad of [await preview(name,'other'),await preview(name,'missing'),await preview('outside-link/'+name)]) expect(bad.ok).toBe(false)
  const archive=await preview(join(cwd,name))
  if (!archive.ok) throw Error(archive.error)
  const result=await processMedia({ op:'unpack',bytes:archive.bytes },exportsRoot)
  if (!result.ok) throw Error(result.error)
  expect(result.entries).toHaveLength(11)
  const unique=new Set<string>()
  for(const file of files) {
    const path='cards/'+file
    const picture=await preview(path)
    if (!picture.ok || !picture.bytes) throw Error('missing page '+path)
    expect(result.entries?.find(entry=>entry.name===path)?.bytes).toEqual(picture.bytes)
    unique.add(Buffer.from(picture.bytes).toString('base64'))
  }
  expect(unique.size).toBe(8)
})
