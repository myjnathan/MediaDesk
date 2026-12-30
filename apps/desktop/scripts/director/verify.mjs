import {fileURLToPath} from 'node:url'
import {join,dirname,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {readFile,open} from 'node:fs/promises'

const local=dirname(fileURLToPath(import.meta.url))
const manifest=JSON.parse(await readFile(join(local,'manifest.json'),'utf8'))
const verified=new Map()

// Engine files live outside the project. Neither the model nor a draft can choose this location.
export async function verifyPack(signal,folder=join(local,'engines')){
 if(process.platform+'-'+process.arch!==manifest.arch)throw Error('platform')
 for(const [name,wanted] of Object.entries(manifest.files)){
  signal.throwIfAborted()
  const f=await open(join(folder,name),'r')
  try{
   const info=await f.stat({bigint:true})
   if(!info.isFile())throw Error('invalid file')
   const tag=[info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].join('|')
   if(verified.get(name)===tag)continue
   const hash=createHash('sha256')
   const buf=Buffer.alloc(1024*1024)
   while(true){
    signal.throwIfAborted()
    const {bytesRead}=await f.read(buf,0,buf.length,null)
    if(!bytesRead)break
    hash.update(buf.subarray(0,bytesRead))
   }
   if(hash.digest('hex')!==wanted)throw Error('verification failed')
   verified.set(name,tag)
  }finally{await f.close()}
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 await verifyPack(new AbortController().signal)
 console.log('Verified',Object.keys(manifest.files).length,'local files')
}
