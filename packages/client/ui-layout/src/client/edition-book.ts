import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { destinations } from './PublishRules.ts'
import { latest, type Work } from './studio-store.ts'

type Target = { work: string; account: string; platform: string; version: number }
const postId = /^[A-Za-z0-9_-]{1,96}$/
const sourceName = /^[\p{L}\p{N} ·_-]{1,48}$/u
type Post = Target & { post: string }
type Preparation = Target & { kind: string; digest: string; files: string[]; request: string }
type Goal = 'learn' | 'reference' | 'discussion'
function validGoal(value:unknown):value is Goal {
  return value==='learn'||value==='reference'||value==='discussion'
}
type Sample = Post & { goal?: Goal; attempts: number; successes: number; views?: number }
type Batch = { id: string; source: string; date: string; records: Sample[] }
type Issue=Target & { digest:string;request:string;state:'retry'|'unknown' }
type Run={ version:number;batch:string;at:number;copy?:string }
type Mandate=Omit<Target,'version'>&{
  goal:Goal
  start:number
  last:number
  status:'active'|'paused'|'stopped'
  runs:Run[]
}
type Book = { mandates?:Mandate[];issues?:Issue[]; prepared: (Preparation & { time: number })[]; posts: Post[]; batches: Batch[] }
const key = 'mediadesk.edition-book.v1'

/**
 * @returns An empty collection for a profile without existing records.
 */
export function emptyBook(): Book {
  return { prepared: [], posts: [], batches: [] }
}

function target(work: Work, version: number): Target {
  if (!work.edition) throw Error('请先选择账号稿。')
  return { work: work.id, platform: destinations[work.channel].id, account: work.edition.account, version }
}
function matches(left: Target, right: Target) {
  return left.work === right.work && left.version === right.version &&
    left.account === right.account && left.platform === right.platform
}

/**
 * Only the live, account-bound official composer can issue a preparation.
 * @param book - Current local delivery records.
 * @param work - Selected account copy.
 * @param ticket - Validated composer result for one request.
 * @returns An idempotent receipt without any publication status.
 */
export function recordPreparation(book: Book, work: Work, ticket: Preparation): Book {
  const revision = latest(work)
  if (!matches(ticket, target(work, revision.version)) || !ticket.request || ticket.kind !== 'handover'
    || !/^[0-9a-f]{64}$/.test(ticket.digest) || !ticket.files.length
    || JSON.stringify(ticket.files) !== JSON.stringify(revision.media)) throw Error('账号、版本或素材不一致，未记录交接。')
  const issue=deliveryIssue(book,work)
  if(issue){
    if(issue.request!==ticket.request||issue.digest!==ticket.digest)throw Error('已切换交接请求。')
    book={ ...book,issues:(book.issues??[]).filter(i=>i!==issue) }
  }
  if (book.prepared.some(p => matches(p, ticket) && p.digest === ticket.digest)) return book
  return { ...book, prepared: [{ ...ticket, time: Date.now() }, ...book.prepared] }
}

export function deliveryIssue(book:Book|undefined,work:Work){
  if(!book||!work.edition)return
  const row=target(work,latest(work).version)
  return book.issues?.find(i=>matches(i,row))
}

export function deliveryAttempt(work:Work,digest:string,request:string,seen:string|undefined,state:Issue['state']){
  const before=loadBook()
  const last=deliveryIssue(before,work)
  if(last?.request!==seen||last&&last.digest!==digest)throw Error('交接状态有变化，请重新核对。')
  const issue={ ...target(work,latest(work).version),digest,request,state }
  saveBook(before,{ ...before,issues:[...(before.issues??[]).filter(i=>i!==last),issue] })
}

/**
 * Author attestation is explicit and separate from any transfer receipt.
 * @param book - Current local delivery records.
 * @param work - Selected account copy.
 * @param version - Exact saved revision number.
 * @param id - Platform post identifier supplied by the author.
 * @returns An immutable historical link for later imports.
 */
export function attachPost(book: Book, work: Work, version: number, id: string): Book {
  const post = id.trim()
  if (!postId.test(post)) throw Error('只填平台帖子 ID，请勿粘贴网址。')
  if (!work.revisions.some(r => r.version === version)) throw Error('找不到这个历史版本。')
  const row = { ...target(work, version), post }
  const prior = book.posts.find(p => p.platform === row.platform && p.post === post)
  if (prior && matches(prior, row)) return book
  if (prior || book.posts.some(p => matches(p, row))) throw Error('帖子或版本已有登记，未覆盖。')
  return { ...book, posts: [...book.posts, row] }
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(k => keys.includes(k))
}
function count(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000_000
}
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(+date) && date.toISOString().slice(0,10) === value
}

/**
 * Validate the entire file against independently registered posts before storing any aggregate.
 * @param book - Current local delivery records.
 * @param raw - Untrusted JSON aggregates.
 * @param consent - One file authorization from the author.
 * @returns The complete batch or the original collection for a replay.
 */
export function ingest(book: Book, raw: unknown, consent: boolean): Book {
  if (!consent) throw Error('请先确认你有权使用这份反馈。')
  if (!fields(raw, ['source','date','records']) || typeof raw.source !== 'string'
    || !sourceName.test(raw.source) || !raw.source.trim()
    || !validDate(raw.date) || !Array.isArray(raw.records) || !raw.records.length || raw.records.length > 100) {
    throw Error('请检查来源、日期与记录格式，每次导入 1 至 100 条。')
  }
  const records: Sample[] = []
  const { source, date } = raw
  const seen = new Set<string>()
  for (const [i, row] of raw.records.entries()) {
    const line = '第 ' + String(i + 1) + ' 条'
    if (!fields(row, ['platform','account','work','version','post','attempts','successes','views','goal'])
      || (row.goal!==undefined && !validGoal(row.goal))
      || (row.views !== undefined && !count(row.views))) throw Error(line + '包含无效字段。')
    const onlyViews = row.attempts === undefined && row.successes === undefined && count(row.views)
    const attempts = onlyViews ? 0 : row.attempts
    const successes = onlyViews ? 0 : row.successes
    if (!count(attempts) || !count(successes) || successes > attempts) throw Error(line + '统计数量无效。')
    const post = book.posts.find(p => p.platform === row.platform && p.post === row.post &&
      p.account === row.account && p.work === row.work && p.version === row.version)
    if (!post) throw Error(line + '未匹配到已登记的历史帖，请核对作品、平台、账号和版本。')
    const identity = post.platform + '/' + post.post
    if (seen.has(identity)) throw Error(line + '帖子重复。')
    seen.add(identity)
    const sample:Sample = { ...post, attempts, successes,
      ...(row.goal && { goal:row.goal }), ...(row.views === undefined ? {} : { views: row.views }) }
    const previous = book.batches.find(b => b.records.some(r => matches(r, post)))
    if (previous) {
      const prior = previous.records.find(r => matches(r, post))
      if (previous.source !== source || previous.date !== date || prior?.attempts !== attempts ||
        prior.successes !== successes || (prior.goal??'learn')!==(sample.goal??'learn') || prior.views !== sample.views) throw Error(line + '与已有快照冲突，请先撤回原批次。')
    } else records.push(sample)
  }
  if (!records.length) return book
  const batch={ id:randomUUID(),date,source,records }
  const next={ ...book,batches:[...book.batches,batch] }
  if(book.mandates)next.mandates=book.mandates.map(m=>execute(m,batch,Date.now()))
  return next
}

/**
 * @param book - Current local delivery records.
 * @param id - Local import batch identifier.
 * @returns All remaining sources, without derived metrics from the removed batch.
 */
export function revoke(book: Book, id: string): Book {
  const next={ ...book, batches: book.batches.filter(batch => batch.id !== id) }
  if(book.mandates)next.mandates=book.mandates.map(m=>({ ...m,runs:m.runs.map((run)=>{
    if(run.batch!==id)return run
    const { version,batch,at }=run
    return { version,batch,at }
  }) }))
  return next
}

/**
 * @param book - Current local delivery records.
 * @param work - Selected account copy.
 * @param version - Exact saved revision number.
 * @returns Evidence for this revision only. The percentage is unknown without attempts.
 */
export function review(book: Book, work: Work, version: number) {
  const edition = target(work, version)
  for (const batch of book.batches) {
    const sample = batch.records.find(row => matches(row, edition))
    if (sample) return { batch, sample, percent: sample.attempts ? 100 * sample.successes / sample.attempts : undefined }
  }
  return undefined
}

const week=7*24*60*60*1000
function owns(m:Mandate,t:Target){
  return m.work===t.work&&m.account===t.account&&m.platform===t.platform
}

export function commission(book:Book,work:Work){
  const t=target(work,latest(work).version)
  return book.mandates?.find(m=>owns(m,t))
}

export function commissionStatus(m:Mandate,now=Date.now()){
  if(m.status==='stopped')return 'stopped'
  if(now<m.last||now>=m.start+week)return 'expired'
  return m.runs.length>=3?'full':m.status
}

export function control(book:Book,work:Work,action:'start'|'pause'|'resume'|'stop',goal:Goal):Book{
  const m=commission(book,work)
  const now=Date.now()
  const state=m&&commissionStatus(m,now)
  let next:Mandate
  if(action==='start'){
    if(state&&state!=='stopped'&&state!=='expired')return book
    const { platform,account }=target(work,latest(work).version)
    next={ platform,account,work:work.id,goal,start:now,last:now,status:'active',runs:[] }
  }else{
    if(!m||state==='stopped'||state==='expired'||action==='pause'&&state!=='active'||
       action==='resume'&&state!=='paused')return book
    next={ ...m,last:now,status:action==='pause'?'paused':action==='resume'?'active':'stopped' }
  }
  return { ...book,mandates:[...(book.mandates??[]).filter(x=>x!==m),next] }
}

// One import and all resulting runs are committed by the same checked ledger write.
function execute(m:Mandate,batch:Batch,now:number):Mandate{
  if(commissionStatus(m,now)!=='active')return m
  const runs=m.runs.slice()
  for(const row of batch.records){
    if(runs.length>=3)break
    if(!owns(m,row)||(row.goal??'learn')!==m.goal||!row.attempts||runs.some(r=>r.version===row.version))continue
    runs.push({ version:row.version,batch:batch.id,at:now,copy:writeCandidate(row) })
  }
  return runs.length===m.runs.length?m:{ ...m,last:now,runs }
}

export function commissionedCopy(book:Book,work:Work,version:number){
  const source=review(book,work,version)
  const m=commission(book,work)
  if(!source||!m||!source.sample.attempts||m.goal!==(source.sample.goal??'learn')||
    !m.runs.some(r=>r.version===version&&r.batch===source.batch.id))return
  const rev=work.revisions.find(r=>r.version===version)
  if(!rev)return
  const run=m.runs.find(r=>r.version===version&&r.batch===source.batch.id)
  if(!run?.copy||run.copy!==writeCandidate(source.sample))return
  return run.copy.replace('{作品}',()=> '「'+(rev.title.trim()||'这张照片')+'」')
}
function writeCandidate(sample:Sample){
  const topic='{作品}'
  const follow=sample.attempts===sample.successes
  switch(sample.goal??'learn'){
    case 'discussion':return follow?'换成你来拍，'+topic+'还可以怎么构图？':
      '看完'+topic+'，你会保留更多环境，还是靠近主体？说说你最在意的一个细节。'
    case 'reference':return follow?'延伸查阅 · '+topic+'。下次换个场景，试着对照同一个细节。':
      '速查 · '+topic+'。先看主体，再看光线，最后沿画面四边检查干扰。'
    case 'learn':return follow?'进阶练习 · '+topic+'。换个时间再拍一次，比较光影变化。':
      '跟拍练习 · '+topic+'。固定机位拍一张，再只改变主体的位置拍一张。两张里，哪张更突出主体？'
  }
}

function validMandate(m:Mandate|null){
  return !!m&&validTarget({ ...m,version:1 })&&validGoal(m.goal)&&['active','paused','stopped'].includes(m.status)&&
    Number.isSafeInteger(m.start)&&m.start>0&&Number.isSafeInteger(m.last)&&m.last>=m.start&&m.last<m.start+week&&
    Array.isArray(m.runs)&&m.runs.length<=3&&m.runs.every((r:Run|null,i)=>r&&typeof r.batch==='string'&&r.batch.length>0&&
      (r.copy===undefined||typeof r.copy==='string'&&r.copy.length<=500)&&
      Number.isSafeInteger(r.version)&&r.version>0&&m.runs.findIndex(x=>x.version===r.version)===i&&
      Number.isSafeInteger(r.at)&&r.at>=m.start&&r.at<=m.last)
}

function validTarget(t: Target | null) {
  return !!t && (t.platform === 'red' || t.platform === 'douyin') && typeof t.work === 'string' &&
    t.work.length > 0 && typeof t.account === 'string' && t.account.length > 0 &&
    Number.isSafeInteger(t.version) && t.version > 0
}

function isBook(book: Book | null) {
  if (!Array.isArray(book?.posts) || !Array.isArray(book.prepared) || !Array.isArray(book.batches)) return false
  const unique = new Set<string>()
  function add(parts: unknown[]) {
    const id = JSON.stringify(parts)
    if (unique.has(id)) return false
    unique.add(id)
    return true
  }
  if(book.issues!==undefined&&(!Array.isArray(book.issues)||!book.issues.every(i=>validTarget(i)&&
    add(['issue',i.work,i.platform,i.account,i.version])&&typeof i.request==='string'&&!!i.request&&
    typeof i.digest==='string'&&/^[a-f0-9]{64}$/.test(i.digest)&&['unknown','retry'].includes(i.state))))return false
  if(book.mandates!==undefined&&(!Array.isArray(book.mandates)||!book.mandates.every(m=>validMandate(m)&&
    add(['mandate',m.work,m.account,m.platform]))))return false
  const known = new Set<string>()
  const identity = (p: Post) => JSON.stringify([p.work,p.platform,p.account,p.version,p.post])
  for (const p of book.posts) {
    if (!validTarget(p) || typeof p.post !== 'string' || !postId.test(p.post)
      || !add(['post',p.platform,p.post]) || !add(['version',p.work,p.platform,p.account,p.version])) return false
    known.add(identity(p))
  }
  for (const p of book.prepared) {
    if (!validTarget(p) || p.kind !== 'handover' || !Number.isFinite(p.time)
      || typeof p.digest !== 'string' || !/^[0-9a-f]{64}$/.test(p.digest) || !p.request
      || !Array.isArray(p.files) || !p.files.length || !p.files.every(f => typeof f === 'string')) return false
  }
  return book.batches.every((b:Batch|null) => typeof b?.id === 'string' && !!b.id && add(['batch',b.id])
    && typeof b.source === 'string' && sourceName.test(b.source) && validDate(b.date)
    && Array.isArray(b.records) && b.records.length > 0 && b.records.length <= 100 &&
    b.records.every(s => validTarget(s) && known.has(identity(s)) && add(['sample',s.platform,s.post])
      && (s.goal===undefined || validGoal(s.goal)) && count(s.attempts) && count(s.successes) && s.successes <= s.attempts
      && (s.views === undefined || count(s.views))))
}

/**
 * @returns Validated project records. Malformed records are left untouched.
 */
export function loadBook(): Book {
  const raw = localStorage.getItem(key)
  if (raw === null) return emptyBook()
  const book = JSON.parse(raw, (_key, value:unknown)=>{
    if (!value || typeof value!=='object'|| !('metricCounts' in value))return value
    const { metricCounts,...rest }=value
    if(!('goal' in rest)||!validGoal(rest.goal)||rest.goal==='learn'||
      !('attempts' in rest)||rest.attempts!==0||!('successes' in rest)||rest.successes!==0||
      !Array.isArray(metricCounts)||metricCounts.length!==2||!count(metricCounts[0])||!count(metricCounts[1]))throw Error('统计口径无法核实。')
    return { ...rest,attempts:metricCounts[0],successes:metricCounts[1] }
  }) as Book
  if (!isBook(book)) throw Error('无法读取交付记录，已保留原数据。')
  return book
}

/**
 * Do not replace a newer snapshot with a stale file-reader result.
 * @param before - Last observed project records.
 * @param next - Validated replacement.
 */
export function saveBook(before: Book, next: Book) {
  if (JSON.stringify(loadBook()) !== JSON.stringify(before)) throw Error('记录已更新，请重新打开分账号交付。')
  if (!isBook(next)) throw Error('记录不完整，未覆盖已有数据。')
  if (next !== before) {
    // Legacy readers only know practice outcomes. Never show other metrics as practice.
    const batches=next.batches.map(batch=>({ ...batch,records:batch.records.map((row)=>{
      if(!row.goal||row.goal==='learn')return row
      return { ...row,attempts:0,successes:0,metricCounts:[row.attempts,row.successes] }
    }) }))
    localStorage.setItem(key, JSON.stringify({ ...next,batches }))
    window.dispatchEvent(new Event('alca:edition-book'))
  }
}

/** Read only the exact account's rows, including retained historical records.
 * @param book - Locally validated delivery evidence.
 * @param work - Account edition from the shelf.
 * @returns Matching records with media checked against each retained revision.
 */
export function editionRecords(book:Book, work:Work) {
  const owns = (r:Target) => matches(r,target(work,r.version))
  const posts = book.posts.filter(owns)
  const receipts = book.prepared.filter(owns)
  const prepared = receipts.filter(row => work.revisions.some(rev=>rev.version===row.version &&
    JSON.stringify(rev.media)===JSON.stringify(row.files)))
  return { posts,receipts,prepared }
}

/** @param book - Undefined when storage failed.
 * @param work - Exact saved copy.
 * @returns Evidence for the latest version only. An older transfer never proves a newer one.
 */
export function editionStatus(book:Book|undefined,work:Work) {
  if(!book || !work.edition)return '交付状态未知'
  const { posts,receipts,prepared }=editionRecords(book,work)
  const version=latest(work).version
  if(posts.some(p=>p.version===version))return '作者已登记 · 官网未核实'
  const issue=deliveryIssue(book,work)
  if(issue)return issue.state==='retry'?'未上传 · 可单独重试':'结果未知 · 请核对官网'
  if(prepared.some(p=>p.version===version))return '已填入 · 未确认发布'
  if(receipts.some(p=>p.version===version))return '素材顺序不符 · 需重新准备'
  if(receipts.some(p=>p.version<version)||posts.some(p=>p.version<version))return '稿件已更新 · 需重新准备'
  return '本地稿 · 暂无交付记录'
}

/** Trace saved origin edges only. A family name, label or matching title is insufficient.
 * @param all - Current project shelf.
 * @param source - Saved platform source.
 * @returns Directly linked account copies with both source revisions still available.
 */
export function siblingEditions(all:Work[],source:Work) {
  const linked=(child:Work,parent:Work)=> child.origin?.work===parent.id &&
    parent.revisions.some(r=>r.version===child.origin?.version)
  const sources=all.filter(w=>!w.edition && w.channel!==source.channel && (linked(w,source)||linked(source,w)))
  return all.filter(w=>w.edition && sources.some(parent=>parent.channel===w.channel &&
    parent.id===w.edition?.source && parent.revisions.some(r=>r.version===w.edition?.version)))
}
