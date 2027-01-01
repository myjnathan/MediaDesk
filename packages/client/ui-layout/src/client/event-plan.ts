export type Cue={id:string;source:string;start:number;end:number;text:string;speaker:string}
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
    return {id:JSON.stringify([source,i]),source,start,end:Math.min(end,duration),speaker:(match?.[1]??match?.[2]??'').trim(),text}
  })
}
export function analyse(cues:Cue[]){
  const chapters:{title:string;cueId:string}[]=[]
  let last=-Infinity
  const scored=cues.map((c,i)=>{
    if(c.source!==cues[i-1]?.source||c.start-last>=90||c.start-(cues[i-1]?.end??0)>10){
      chapters.push({title:c.text.slice(0,22),cueId:c.id})
      last=c.start
    }
    const points=Number(/核心|关键|第一次|因为|建议|精彩|所以|重要|真正|最|\d+%/.test(c.text))*3+Math.min(c.text.length,50)/25
    return {points,i}
  })
  const highlights=scored.sort((a,b)=>b.points-a.points).slice(0,Math.min(12,Math.ceil(cues.length/3))).sort((a,b)=>a.i-b.i).map(row=>cues[row.i]!.id)
  return {chapters,highlights}
}
export function edition(title:string,cues:Cue[]){
  let clock=0
  const srt=cues.map((cue,i)=>{
    const at=clock
    clock+=cue.end-cue.start
    return String(i+1)+'\n'+stamp(at)+' --> '+stamp(clock)+'\n'+cue.text
  }).join('\n\n')
  return {srt,...scriptCopy(title,cues)}
}
function scriptCopy(title: string, cues: Cue[]): { radio: string; red: string; douyin: string; article: string; cover: string } {
  const clean = (t: string): string => t.replace(/\s+/g, " ").trim();
  const clip = (t: string, n: number): string => { const s = clean(t); return s.length > n ? `${s.slice(0, n)}…` : s; };
  const uniq = (xs: string[]): string[] => xs.filter((v, i) => v.length > 0 && xs.indexOf(v) === i);
  const who = (c: Cue): string => clean(c.speaker) || "现场";
  const from = (c: Cue): string => clean(c.source) || "来源未标注";
  const note = "发言文本为编辑整理笔记，可能经删节或改写，并非逐字核实引语。";
  const publicNote = "注：内容为编辑整理笔记，可能经删节或改写，并非逐字引语。";
  if (cues.length === 0) {
    const empty = `《${title}》暂无可整理的发言。`;
    return { radio: empty, red: empty, douyin: empty, article: empty, cover: title };
  }
  const list = cues;
  const speakers = uniq(list.map(who));
  const names = speakers.length === 1 ? speakers[0] : speakers.join("、");
  const radioParts: string[] = [`主播：各位听众好，欢迎收听《${title}》。本期节目依次播出${names}的发言。${note}`];
  let clock = 0;
  list.forEach((c, i) => {
    const prev = list[i - 1];
    if (prev) {
      radioParts.push(who(prev) === who(c)
        ? `主播：接下来继续听${who(c)}的发言。`
        : `主播：刚才听到的是${who(prev)}的发言，接下来请听${who(c)}的发言。`);
    }
    const airStart = clock;
    const airEnd = airStart + (c.end - c.start);
    clock = airEnd;
    radioParts.push(`【原声轨 ${stamp(airStart)}–${stamp(airEnd)}】${from(c)}｜原素材 ${stamp(c.start)}–${stamp(c.end)}｜${who(c)}：${clean(c.text)}`);
  });
  radioParts.push("主播：本期节目到这里结束，感谢收听。以上发言为编辑整理笔记，引用前请核对原素材。");
  const radio = radioParts.join("\n\n");
  const red = `《${title}》\n${list.map((c) => `${who(c)}：${clip(c.text, 46)}`).join("\n")}\n${publicNote}`;
  const douyin = `《${title}》\n${list.map((c) => `${who(c)}：${clip(c.text, 40)}`).join("\n")}\n${publicNote}`;
  const body = list.map((c) => `${who(c)}：${clean(c.text)}`).join("\n\n");
  const article = `《${title}》\n\n${body}\n\n${publicNote}`;
  const quote = list.map((c) => clean(c.text)).find((t) => t.length > 0) || "";
  const cover = [`《${title}》`, speakers.slice(0, 2).join(" / "), clip(quote, 24)].filter((s) => s.length > 0).join("\n");
  return { radio, red, douyin, article, cover };
}
