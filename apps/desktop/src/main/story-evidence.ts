export type Evidence = {title:string;snippet:string;url:string;date?:string};

export function recentEnough(goal:string,date:string|undefined,now=new Date()) {
  if (!date || !/^\d{4}-\d\d-\d\d/.test(date)) return false;
  const published = new Date(date.slice(0,10)+"T00:00:00");
  if (!Number.isFinite(+published) || published > now || published.getDate() !== Number(date.slice(8,10))) return false;
  const start = new Date(now);
  start.setHours(0,0,0,0);
  const end = new Date(start);
  if (/昨天|昨日/.test(goal)) {
    start.setDate(start.getDate()-1);
    return +published===+start;
  }
  if (/上周/.test(goal)) {
    end.setDate(end.getDate()-(end.getDay()+6)%7);
    start.setTime(+end);
    start.setDate(start.getDate()-7);
    return published>=start && published<end;
  }
  if (/上个月|上月/.test(goal)) {
    end.setDate(1);
    start.setDate(1);
    start.setMonth(start.getMonth()-1);
    return published>=start && published<end;
  }
  if (/本月|这个月/.test(goal)) start.setDate(1);
  else if (/本周|这周/.test(goal)) start.setDate(start.getDate()-(start.getDay()+6)%7);
  else if (/今年/.test(goal)) start.setMonth(0,1);
  else if (!/今日|今天|实时/.test(goal)) start.setDate(start.getDate()-6);
  return published >= start;
}

export function groundedPages(raw:unknown[], sources: Evidence[]) {
  if (!sources.length) return "";
  return raw.map((value,i)=>{
    if (i===0) return "";
    const item = value as {source:number;quote:string};
    const row = sources[item.source-1];
    if (!Number.isInteger(item.source) || !row || typeof item.quote!=="string" ||
      item.quote.trim().length<6 || item.quote.length>80 || !row.snippet.includes(item.quote)) throw Error("source");
    return "第"+(i+1)+"页 · "+row.title+" "+(row.date??"")+"\n"+item.quote+"\n"+row.url;
  }).filter(Boolean).join("\n\n");
}
