import {test} from 'node:test'
import assert from 'node:assert/strict'
import {planStudio} from '../../../packages/client/ui-layout/src/client/studio-actions.ts'
import {readShelf} from '../../../packages/client/ui-layout/src/client/studio-store.ts'
import {readJournal,writeJournal} from '../../../packages/client/ui-layout/src/client/draft-journal.ts'

const images=Array.from({length:8},(_,i)=>'cards/0'+String(i+1)+'.png')
const exports=images.map((_,i)=>'MediaDesk-11111111-0000-4000-8000-00000000000'+String(i)+'.png')
function editor(){
 const map=new Map()
 globalThis.localStorage={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)}
 return args=>planStudio(args,{shelf:readShelf(),journal:readJournal(localStorage),changed:()=>{}})
}
for(const area of ['creation','works'])test('ordered batch, one version, no partial write, stable reopen '+area,()=>{
 const query=editor()
 const args={area,action:'create',title:'海边',body:'8 张照片',images}
 const plan=query(args)
 assert.ok('commit' in plan,JSON.stringify(plan))
 assert.equal(plan.commit(exports.slice(0,3)).ok,false)
 assert.equal(query({area,action:'list'}).data.some(x=>x.title==='海边'),false)
 const {data}=plan.commit(exports)
 assert.equal(data.mediaCount,8)
 assert.deepEqual(data.media,exports)
 assert.equal(plan.commit(exports).ok,false)
 const again=query({area,action:'get',id:data.id}).data
 assert.deepEqual(again.media,exports)
 const second=query({area,action:'update',id:data.id,revision:data.revision,body:'补充说明'})
 assert.deepEqual(second.commit().data.media,exports)
 assert.equal(query({area,action:'update',id:data.id,revision:data.revision,images}).code,'conflict')
})
test('refuse ambiguous paths, raw exports and duplicates',()=>{
 const query=editor()
 for (const list of [['/private/1.png'],['../1.png'],['.env'],['cards/../1.png'],['1.png','1.png'],['1.zip'],['ONE.ZIP'],['1.zip','2.png'],[],['file:///tmp/1.png'],['../x.zip']]){
  assert.equal(query({area:'works',action:'create',title:'t',body:'b',images:list}).ok,false)
 }
 assert.equal(query({area:'works',action:'create',title:'t',body:'b',media:exports}).ok,false)
})

test('existing text-only journal entries inherit the original version media before batch append',()=>{
 const query=editor()
 const work=query({area:'works',action:'create',title:'原作品',body:'原正文',images:images.slice(0,2)}).commit(exports.slice(0,2)).data
 const draft={id:work.id,base:work.id,channel:work.channel,version:work.version,kind:'current',title:work.title,body:'已改一半',tags:''}
 writeJournal(localStorage,readJournal(localStorage),[draft],draft.id,{})
 const prior=query({area:'creation',action:'get',id:draft.id}).data
 assert.equal(prior.mediaCount,2)
 const plan=query({area:'creation',action:'update',id:draft.id,revision:prior.revision,images:images.slice(2)})
 assert.deepEqual(plan.batch.existing,exports.slice(0,2))
 const result=plan.commit(exports.slice(2))
 assert.deepEqual(result.data.media,exports)
 assert.equal(result.data.body,draft.body)
})

test('appending from another platform selects exactly the target work, without overwriting an active draft',()=>{
 const query=editor()
 const first=query({area:'works',action:'create',channel:'小红书',title:'海边',body:'原文'}).commit().data
 const second=query({area:'works',action:'create',channel:'X 英文',title:'Cloud',body:'Gentle'}).commit().data
 const patch={area:'works',action:'update',id:first.id,revision:second.revision,images}
 const plan=query(patch)
 assert.equal(plan.batch.channel,'小红书')
 assert.equal(plan.batch.copy.body,'原文')
 const result=plan.commit(exports)
 assert.equal(result.data.active,true)
 assert.equal(readShelf().current,first.id)
 assert.equal(result.data.version,2)
 assert.equal(query({area:'works',action:'get',id:second.id}).data.mediaCount,0)
 const draft=query({area:'creation',action:'create',channel:'抖音',title:'未确认',body:'不能丢'}).commit().data
 const active=readJournal(localStorage)
 assert.equal(query({area:'works',action:'create',channel:'小红书',title:'新图文',body:'勿替换',images}).code,'busy')
 assert.deepEqual(readJournal(localStorage),active)
 assert.equal(query({area:'creation',action:'get',id:draft.id}).data.body,'不能丢')
})

test('ordered text cards need no image files and cannot be mixed, blank or clipped',()=>{
 const query=editor()
 const cards=images.map((_,i)=>'第'+String(i+1)+'页\n页面说明')
 const input={area:'works',action:'create',channel:'小红书',title:'一组知识卡',body:'一起看完八页。',cards}
 for(const bad of [[],['',''],['没有说明'],['标题\n'],['标题\n说明\n更多'],['字'.repeat(25)+'\n简介'],['页\n'+'长'.repeat(121)],cards.concat(cards)]) {
   assert.equal(query({...input,cards:bad}).ok,false)
 }
 assert.equal(query({...input,images}).ok,false)
 const plan=query(input)
 assert.deepEqual(plan.batch?.cards,cards)
 assert.equal(plan.commit(exports.slice(1)).ok,false)
 assert.equal(query({area:'works',action:'list'}).data.some(row=>row.title===input.title),false)
 const saved=plan.commit(exports)
 assert.equal(saved.data.mediaCount,8)
 assert.deepEqual(saved.data.media,exports)
 assert.equal(saved.data.channel,'小红书')
})
