import { latest,type Work } from './studio-store.ts'
import { editionRecords,review,type emptyBook } from './edition-book.ts'

export type Ledger=ReturnType<typeof emptyBook>
export type Aim='learn'|'discussion'|'reference'
export function evidenceFor(book:Ledger,work:Work,goal:Aim){
  if(!work.edition||!work.revisions.length)return
  const v=latest(work).version
  const result=review(book,work,v)
  if(!result||(result.sample.goal??'learn')!==goal)return
  if(!editionRecords(book,work).posts.some(p=>p.version===v&&p.post===result.sample.post))return
  return result
}

export function questions(raw:string){
  return [...new Set(raw.split(/\r?\n/).map(x=>x.trim()).filter(x=>/[?？]|怎么|为什么|如何|吗$/.test(x)))]
}

export function action(aim:Aim,full:boolean){
  if(aim==='discussion')return full?'下一稿邀请读者给出另一种构图。':'试试让读者在两种构图中选一张，并解释选择。'
  if(aim==='reference')return full?'试着增加一个进阶对照案例。':'在结尾放一份三步速查表。'
  return full?'换一个场景复测同一技巧。':'拆出一个操作步骤，请读者拍前后对照。'
}

export function metricText(percent:number){
  if(percent>0&&percent<0.01)return '<0.01%'
  if(percent>99.99&&percent<100)return '>99.99%'
  return String(Math.round(percent*100)/100)+'%'
}
