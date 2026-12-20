const eightHours=8*3600_000;
const phases=new Map([["Full Moon","满月"],["New Moon","新月"],["First Quarter","上弦月"],["Last Quarter","下弦月"]]);
export function moonCalendar(query:string,now=new Date()){
  if(!/^(本月|这个月)(的)?(天象|月相|观月日历|月相日历)$/.test(query))return;
  const today=new Date(+now+eightHours).toISOString().slice(0,10);
  const start=new Date(today.slice(0,8)+"01T00:00:00Z");
  const previous=new Date(+start-86400_000).toISOString().slice(0,10);
  const url="https://aa.usno.navy.mil/api/moon/phases/date?date="+previous+"&nump=6";
  return {url,today};
}

export function moonSource(calendar:{url:string;today:string},data:unknown){
  if(!Array.isArray(data))throw Error("无月相数据");
  const events:string[]=[];
  let last=0;
  for(const row of data){
    const phase=phases.get(row?.phase);
    if(!phase||![row.year,row.month,row.day].every(Number.isInteger)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time))throw Error("月相格式异常");
    const [h,m]=row.time.split(":").map(Number);
    const utc=new Date(Date.UTC(row.year,row.month-1,row.day,h,m));
    if(utc.getUTCDate()!==row.day||utc.getUTCMonth()+1!==row.month||+utc<=last)throw Error("月相日期异常");
    last=+utc;
    const local=new Date(last+eightHours);
    const iso=local.toISOString();
    if(iso.slice(0,7)===calendar.today.slice(0,7))
      events.push((local.getUTCMonth()+1)+"月"+local.getUTCDate()+"日 "+iso.slice(11,16)+" "+phase);
  }
  if(events.length<3||events.length>5)throw Error("月相数据不足");
  return [{title:"美国海军天文台 · 月相表 · 读取日期",date:calendar.today,url:calendar.url,
    snippet:calendar.today.slice(0,4)+"年，北京时间，月相时刻并非观测时间。"+events.join("；")}];
}

// The model edits the narrative. Dates, labels and silhouettes are bound to the ephemeris.
export function lunarBrief(source?:{url:string;snippet:string}){
  if(!source?.url.startsWith("https://aa.usno.navy.mil/api/moon/phases/date?"))return;
  const events=source.snippet.split("。").at(-1)!.split("；");
  if(events.length<3)throw Error("source");
  const picks=events.slice(-3);
  return {
    contract:"仅输出JSON数组，恰好4项，每项只有title和caption。封面标题2至11字中文，突出本月月相的具体观察问题。首句用“日期按北京时间”加一个简短的观察邀请。不要说“节点”或“每页”。后三页依次对应"+picks.join("、")+"。内页标题由程序标日期和月相。每条caption建议12至16字，硬限制8至23字（含标点），中文单句，给初中生一个可执行动作（何时看、看什么、如何记录），如对照亮面变化。三页句式不能重复，不要每页都让读者画图。已经过去的日期用作回顾。禁止用地球遮挡解释月相，禁止堆砌术语，避免生硬的“亮面最圆”等说法。不能含数字、时刻、日期、绝对观测承诺或其他天象，不得把月相时刻当成可见时刻。不加图层、markdown或说明。",
    scenes(raw:string){
      const pages=JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,""));
      if(!Array.isArray(pages)||pages.length!==4)throw Error("pages");
      return pages.map(({title,caption},i)=>{
        if(typeof caption!=="string"||/[0-9０-９]/.test(caption))throw Error("source");
        const quote=picks[i-1]??picks[0];
        const [date,,phase]=quote.split(" ");
        if(!i&&!caption.includes("北京时间"))throw Error("source");
        if(i&&[...phases.values()].some(name=>name!==phase&&caption.includes(name)))throw Error("source");
        return {title:i?date+"·"+phase:title,caption,source:1,quote,layers:moonArt(i?phase:"",i)};
      });
    }
  };
}
function moonArt(phase:string,page:number){
  const ink="#14253D",gold="#FFDD99",shade="#2C435B";
  const layers:(string|number)[][]=[["r",ink,0,0,1000,1000]];
  const disc=(x:number,y:number,r:number,name:string)=>{
    layers.push(["c",name==="新月"?shade:gold,x,y,r]);
    if(name.includes("弦")) {
      const side=name==="上弦月"?-1:1;
      const edge:number[]=[];
      for(let i=0;i<=24;i++){
        const a=Math.PI*i/24;
        edge.push(Math.round(x+side*r*Math.sin(a)),Math.round(y-r*Math.cos(a)));
      }
      layers.push(["p",shade,...edge]);
    }
  };
  for(const [x,y,r] of [[84,170,5],[315,90,3],[890,240,6],[782,75,4]])
    layers.push(["c","#DCE9DD",x,y,r]);
  if(!phase){
    disc(205,410,110,"上弦月");disc(500,350,145,"满月");disc(795,410,110,"下弦月");
  }else disc(420+page*40,355,185+page*23,phase);
  if(phase&&phase!=="新月"){
    const x=420+page*40, side=phase==="下弦月"?-1:1;
    layers.push(["c","#EBC47F",x+side*78,306,43],["c","#EBC47F",x+side*126,374,19]);
    if(phase==="满月")layers.push(["c","#EBC47F",x-108,440,61],["c","#EBC47F",x-41,495,17]);
  }
  layers.push(["p","#526784",0,705,170,652,390,748,740,625,1000,700,1000,1000,0,1000],
    ["p","#324964",0,755,280,709,617,780,970,677,1000,684,1000,1000,0,1000],
    ["r","#537789",0,786,1000,214],
    ["p","#122335",0,697,203,764,390,808,0,884],
    ["p","#122335",1000,717,721,808,1000,858]);
  for(let i=0;i<3;i++){
    const x=phase?420+page*40:500,w=26+i*17;
    layers.push(["l",phase==="新月"?"#87A1AC":"#E6CB99",x-w,842+i*41,x+w,842+i*41,6,0]);
  }
  return layers;
}
