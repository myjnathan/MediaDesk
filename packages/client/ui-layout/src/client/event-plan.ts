export type Cue={ id:string;source:string;start:number;end:number;text:string;speaker:string }
export type RecoKind = 'interview' | 'experience' | 'action'
export type RecoGroup = {
  id: string
  kind: RecoKind
  reason: string
  source: string
  cueIds: string[]
  start: number
  end: number
}
export type CutPlan = {
  order: string[]
  added: string[]
  skipped: number
  message: string
}
export const cutBudgets = [30, 60, 90] as const

const ADJACENT = 10
const ACK = /^(?:嗯+|啊+|哦+|呃+|好的?|行|可以|对|是的|没错|谢谢|你好|大家好|然后呢?|这个|那个|就是说|怎么说呢?|哈哈+|呵+)+$/
const QUESTION = /[？?]$|(怎么|怎样|如何|为什么|为何|什么|哪里|哪儿|哪个|哪些|谁|多少|几时|几点|是否|能否|能不能|可不可以|有没有|是不是|对不对|好不好|行不行|吗|呢|请问|想问|问一下|怎么办)|请.{0,12}(介绍|说说|讲讲|分享|谈谈|演示|示范)|(介绍|说说|讲讲|分享|谈谈).{0,8}(经验|方法|做法)/
const CORRECTION = /不对|说错|错了|更正|纠正|改口|收回|不是这样|不赞同|不同意|反驳|准确地说|确切地说|更准确|准确讲|应该是|其实我|补充一下|修正/
const MIC = /(麦克风|话筒|声音).{0,6}(测试|试一下|试试|试音|检查|听得到|能听到|听得见|怎么样|喂)|(测试|试一下|试试|试音|试麦|检查|调试).{0,6}(麦克风|话筒|麦)|喂.{0,4}喂|听得到|能听到|听得见|声音怎么样|试音|试麦|调麦|校音/
const HOLD = /稍等|稍候|马上开始|即将开始|马上回来|稍后开始|请等待|等待开始|开始之前|准备开始|请大家就座|请就座|保持安静|请安静|不要走开|正在准备|请稍等/
const NON_ANSWER = /不知道|不清楚|不太清楚|不是很清楚|说不清楚|不了解|不太了解|不太懂|不懂|不确定|不太确定|说不好|不好说|没想法|没什么想法|没法回答|没法说|不好回答|回答不了|答不上来|说不清|没想好|忘了|不记得|不晓得|无可奉告|说不准/
const WITHDRAW = /删掉|删除|删去|删了|撤回|收回|撤销|作废|不算数|不算了|当我没说|别播|别放|忽略(?:刚才|上一句|这句)|(?:上一句|上一段|上面那句|刚才那句|刚才说的|前面那句|这句|这段|这一句).{0,8}(?:删|去掉|不要|不算|作废|撤回|收回|取消|别用|别播|别放)|(?:取消|删掉?|删除|去掉|撤回|收回|撤销|作废|不要|别用|别播|忽略).{0,8}(?:上一句|上一段|上面那句|刚才那句|刚才说的|前面那句|这句|这段|这一句)/
const AD = /扫码|扫一扫|关注.{0,4}(公众号|账号|直播间)|二维码|优惠券|优惠|下单|购买|抢购|领取|限时|免费|报名|抽奖|点赞|转发|评论|私信|广告|赞助|品牌方|赞助商|链接在/
const SLOGAN = /携手|共创|美好明天|再创辉煌|圆满成功|圆满结束|隆重|盛大|热烈欢迎|掌声|口号|精彩纷呈|不容错过|敬请期待|拭目以待|激动人心/
const WELCOME = /^(欢迎|感谢|谢谢|大家好|各位来宾|各位朋友|各位观众)/
const GENERIC = /^(这|那)?最(关键|重要|精彩|棒|好|美|大|难忘|有意义)的?(建议|内容|事情|环节|时刻|瞬间|话)?$/
const ACTION = /(?:先|首先).{0,20}(?:再|然后|接着)|(?:把|将).{0,12}(?:拍|调|放|留|拿|切|拉|推|转|抬|压|贴|靠|对|固定|打开|关闭|设置|检查|擦|清理|摆|支|架|收|立|挂|装|卸|挪|移|降|升|加|减|换|改)|(?:给|为).{0,10}(?:留|放|拍)|贴近|靠近|对准|抓拍|构图|留白|留一点|留出|调小|调大|调低|调高|降低|提高|放慢|加快|放低|抬高|固定|移动|光圈|快门|感光|iso|白平衡|曝光|镜头|角度|位置|焦距|景深|测光|补光|逆光|顺光|光线|背景|前景|画面|方法|步骤|技巧|经验|习惯|通常|一般|注意|记得|最好|应该|避免|提前|预留|保持|准备|检查|记录|安排|清理|布置|采访|提问|收集|设置|打开|关闭|调整|控制|选择|擦干|擦净|支起|架好/i
const EXPERIENCE = /经验|方法|技巧|习惯|通常|一般|以前|上次|过去|每次|总是|记得|注意|最好|建议|避免/

function compact(text: string) {
  return text.replace(/[\s\p{P}\p{S}]+/gu, '')
}
function isQuestion(text: string) { return QUESTION.test(text) }
function isCorrection(text: string) { return CORRECTION.test(text) }
function isWithdrawal(text: string) { return WITHDRAW.test(text) }
function isFiller(text: string) {
  const s = compact(text)
  if (!s) return true
  if (ACK.test(s)) return true
  if (MIC.test(text) || AD.test(text) || SLOGAN.test(text) || HOLD.test(text)) return true
  if (isWithdrawal(text)) return true
  if (!isQuestion(text) && NON_ANSWER.test(text)) return true
  if (GENERIC.test(s)) return true
  if (WELCOME.test(s) && !isQuestion(text) && !ACTION.test(s)) return true
  if (/(精彩|难忘|盛大|隆重|圆满)/.test(s) && !ACTION.test(s)) return true
  return false
}
function substantive(text: string) {
  return compact(text).length >= 3 && !isFiller(text)
}
function groupOf(kind: RecoKind, reason: string, source: string, members: Cue[]): RecoGroup {
  const cueIds = members.map(m => m.id)
  return {
    id: 'group:' + source + ':' + cueIds.join('|'),
    kind,
    reason,
    source,
    cueIds,
    start: Math.min(...members.map(m => m.start)),
    end: Math.max(...members.map(m => m.end)),
  }
}
export function recommendations(cues: Cue[]): RecoGroup[] {
  const sources = new Map<string, { cue: Cue; i: number }[]>()
  cues.forEach((cue, i) => {
    const list = sources.get(cue.source) ?? []
    list.push({ cue, i })
    sources.set(cue.source, list)
  })
  const groups: RecoGroup[] = []
  const usedCue = new Set<string>()
  const usedId = new Set<string>()
  const usedText = new Set<string>()
  for (const [, entries] of sources) {
    const items = entries.sort((a, b) => a.cue.start - b.cue.start || a.i - b.i).map(e => e.cue)
    for (let i = 0; i < items.length; i++) {
      const cue = items[i]
      if (!cue || usedCue.has(cue.id) || usedId.has(cue.id)) continue
      const text = compact(cue.text)
      if (!text || !substantive(cue.text) || usedText.has(text)) continue
      if (isQuestion(cue.text)) {
        const members: Cue[] = [cue]
        let prev: Cue = cue
        let found = false
        let withdrawn = false
        for (let j = i + 1; j < items.length; j++) {
          const next = items[j]
          if (!next || next.source !== cue.source) break
          if (next.start - prev.end > ADJACENT || next.start < prev.start) break
          if (usedCue.has(next.id) || usedId.has(next.id)) break
          if (isWithdrawal(next.text)) {
            members.push(next)
            withdrawn = true
            prev = next
            break
          }
          if (isQuestion(next.text)) break
          if (isCorrection(next.text)) {
            members.push(next)
            prev = next
            continue
          }
          if (found) break
          if (!substantive(next.text)) break
          if (usedText.has(compact(next.text))) break
          found = true
          members.push(next)
          prev = next
        }
        if (!found) continue
        for (const member of members) {
          usedCue.add(member.id)
          usedId.add(member.id)
          if (!withdrawn) usedText.add(compact(member.text))
        }
        if (!withdrawn) groups.push(groupOf('interview', '完整问答', cue.source, members))
        i += members.length - 1
        continue
      }
      if (!ACTION.test(cue.text)) continue
      const members: Cue[] = [cue]
      let prev: Cue = cue
      let withdrawn = false
      for (let j = i + 1; j < items.length; j++) {
        const next = items[j]
        if (!next || next.source !== cue.source) break
        if (next.start - prev.end > ADJACENT || next.start < prev.start) break
        if (usedCue.has(next.id) || usedId.has(next.id)) break
        if (isWithdrawal(next.text)) {
          members.push(next)
          withdrawn = true
          break
        }
        if (!isCorrection(next.text)) break
        members.push(next)
        prev = next
      }
      for (const member of members) {
        usedCue.add(member.id)
        usedId.add(member.id)
        if (!withdrawn) usedText.add(compact(member.text))
      }
      if (withdrawn) {
        i += members.length - 1
        continue
      }
      const experience = EXPERIENCE.test(members.map(m => m.text).join(' '))
      groups.push(groupOf(experience ? 'experience' : 'action', experience ? '现场经验' : '现场行动', cue.source, members))
      i += members.length - 1
    }
  }
  return groups
}
function seconds(code:string){
  const m=/^(?:(\d+):)?([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(code)
  if(!m)throw Error('无法识别字幕时间码。')
  return Number(m[1]??0)*3600+Number(m[2])*60+Number(m[3])+Number(m[4])/1000
}
function stamp(time:number){
  const n=Math.round(time*1000)
  const part=(scale:number,modulo:number)=>String(Math.floor(n/scale)%modulo).padStart(2,'0')
  return [part(3600000,1000),part(60000,60),part(1000,60)].join(':')+','+String(n%1000).padStart(3,'0')
}
export function parseCues(srt:string,source:string,duration:number):Cue[]{
  const blocks=srt.replace(/\r\n?/g,'\n').trim().split(/\n[ \t]*\n+/)
  if(!source||!Number.isFinite(duration)||duration<=0)throw Error('素材时长无效。')
  return blocks.filter(b=>!/^WEBVTT|^NOTE\b/.test(b)).map((block,i)=>{
    const lines=block.trim().split('\n')
    if(lines[1]?.includes('-->'))lines.shift()
    const [a,b]=lines.shift()?.split(/\s+-->\s+/)??[]
    const start=seconds(a??''),end=seconds(b?.split(/\s/)[0]??'')
    const raw=lines.join('\n').trim()
    const match=/^(?:<v ([^>]+)>|([\p{L}\d ·_-]{1,20})[：:])/u.exec(raw)
    const text=raw.slice(match?.[0].length??0).replace(/<\/v>$/,'').trim()
    if(!text||start>=end||end>duration+0.001)throw Error('字幕第 '+String(i+1)+' 段为空或时间超出素材。')
    return { id:JSON.stringify([source,i]),source,start,end:Math.min(end,duration),speaker:(match?.[1]??match?.[2]??'').trim(),text }
  })
}
export function analyse(cues:Cue[]){
  const chapters:{ title:string;cueId:string }[]=[]
  let last=-Infinity
  cues.forEach((c,i)=>{
    if(c.source!==cues[i-1]?.source||c.start-last>=90||c.start-(cues[i-1]?.end??0)>10){
      chapters.push({ title:c.text.slice(0,22),cueId:c.id })
      last=c.start
    }
  })
  const groups=recommendations(cues)
  const seen=new Set<string>()
  const highlights:string[]=[]
  for(const group of groups) for(const id of group.cueIds) if(!seen.has(id)){
    seen.add(id)
    highlights.push(id)
  }
  return { chapters,highlights,groups }
}
export function planRoughCut(cues: Cue[], order: string[], limit: number, visible?: ReadonlySet<string>): CutPlan {
  const index = new Map(cues.map(c => [c.id, c]))
  const selected = new Set(order)
  const duration = (ids: string[]) => ids.reduce((sum, id) => {
    const cue = index.get(id)
    return sum + (cue ? cue.end - cue.start : 0)
  }, 0)
  const used = duration(order)
  if (used > limit) return { order: [...order], added: [], skipped: 0, message: `手选已超过 ${limit} 秒，保持原状。` }
  const ranked = recommendations(cues)
    .map((group, i) => ({ group, i }))
    .sort((a, b) => Number(b.group.kind === 'interview') - Number(a.group.kind === 'interview') || a.i - b.i)
  const chosen: { group: RecoGroup; i: number }[] = []
  let skipped = 0
  let occupied = used
  for (const row of ranked) {
    const { group } = row
    const ids = group.cueIds
    if (!ids.length) continue
    if (visible && !ids.every(id => visible.has(id))) { skipped++; continue }
    const picked = ids.filter(id => selected.has(id)).length
    if (picked === ids.length) continue
    if (picked > 0) { skipped++; continue }
    const seconds = duration(ids)
    if (!(seconds > 0) || occupied + seconds > limit) { skipped++; continue }
    for (const id of ids) selected.add(id)
    chosen.push(row)
    occupied += seconds
  }
  const added = chosen.sort((a, b) => a.i - b.i).flatMap(row => row.group.cueIds)
  const next = [...order, ...added]
  const message = added.length
    ? `已按 ${limit} 秒内追加 ${added.length} 句${skipped ? `，跳过 ${skipped} 组` : ''}。`
    : skipped ? `没有可追加的完整组（${limit} 秒内）。` : ''
  return { order: next, added, skipped, message }
}
export function edition(title:string,cues:Cue[]){
  let clock=0
  const srt=cues.map((cue,i)=>{
    const at=clock
    clock+=cue.end-cue.start
    return String(i+1)+'\n'+stamp(at)+' --> '+stamp(clock)+'\n'+cue.text
  }).join('\n\n')
  return { srt,...scriptCopy(title,cues) }
}
function scriptCopy(title: string, cues: Cue[]): { radio: string; red: string; douyin: string; article: string; cover: string } {
  const clean = (t: string): string => t.replace(/\s+/g, ' ').trim()
  const clip = (t: string, n: number): string => { const s = clean(t); return s.length > n ? `${s.slice(0, n)}…` : s }
  const uniq = (xs: string[]): string[] => xs.filter((v, i) => v.length > 0 && xs.indexOf(v) === i)
  const who = (c: Cue): string => clean(c.speaker) || '现场'
  const from = (c: Cue): string => clean(c.source) || '来源未标注'
  const note = '发言文本为编辑整理笔记，可能经删节或改写，并非逐字核实引语。'
  const publicNote = '注：内容为编辑整理笔记，可能经删节或改写，并非逐字引语。'
  if (cues.length === 0) {
    const empty = `《${title}》暂无可整理的发言。`
    return { radio: empty, red: empty, douyin: empty, article: empty, cover: title }
  }
  const list = cues
  const speakers = uniq(list.map(who))
  const names = speakers.length === 1 ? speakers[0] : speakers.join('、')
  const radioParts: string[] = [`主播：各位听众好，欢迎收听《${title}》。本期节目依次播出${names}的发言。${note}`]
  let clock = 0
  list.forEach((c, i) => {
    const prev = list[i - 1]
    if (prev) {
      radioParts.push(who(prev) === who(c)
        ? `主播：接下来继续听${who(c)}的发言。`
        : `主播：刚才听到的是${who(prev)}的发言，接下来请听${who(c)}的发言。`)
    }
    const airStart = clock
    const airEnd = airStart + (c.end - c.start)
    clock = airEnd
    radioParts.push(`【原声轨 ${stamp(airStart)}–${stamp(airEnd)}】${from(c)}｜原素材 ${stamp(c.start)}–${stamp(c.end)}｜${who(c)}：${clean(c.text)}`)
  })
  radioParts.push('主播：本期节目到这里结束，感谢收听。以上发言为编辑整理笔记，引用前请核对原素材。')
  const radio = radioParts.join('\n\n')
  const red = `《${title}》\n${list.map(c => `${who(c)}：${clip(c.text, 46)}`).join('\n')}\n${publicNote}`
  const douyin = `《${title}》\n${list.map(c => `${who(c)}：${clip(c.text, 40)}`).join('\n')}\n${publicNote}`
  const body = list.map(c => `${who(c)}：${clean(c.text)}`).join('\n\n')
  const article = `《${title}》\n\n${body}\n\n${publicNote}`
  const quote = list.map(c => clean(c.text)).find(t => t.length > 0) || ''
  const cover = [`《${title}》`, speakers.slice(0, 2).join(' / '), clip(quote, 24)].filter(s => s.length > 0).join('\n')
  return { radio, red, douyin, article, cover }
}
