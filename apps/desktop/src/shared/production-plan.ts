export type Format="voice"|"video"|"images";
export function planProduction(goal:string){
  const positive=goal.replace(/(?:不要|不用|无需|禁止|别|不需要|不加|不做|不转)(?:再|使用|添加|生成|自动|进行|转成|打开|调用|做)?(?:中文)?(?:旁白|配音|有声|剪映|MP4|视频|配乐|音乐|背景音乐|音轨)/gi,"");
  const voice=!/无声|静音|不要声音/.test(goal)&&/配音|旁白|有声|朗读|口播音频/.test(positive);
  const edit=/剪映/.test(positive);
  const format:Format=voice?"voice":edit||/MP4/i.test(positive)?"video":"images";
  const draft=/小红书/.test(goal)&&/草稿/.test(goal)&&!/(不要|禁止|别|不必|无需).{0,8}(存|上传|发)/.test(goal);
  const steps=["生成四页图文","核对图文"];
  if(voice)steps.push("中文配音","对齐字幕");
  if(format!=="images")steps.push("编码与回放检查");
  if(edit)steps.push("交给剪映");
  if(draft)steps.push("待核对后存草稿");
  return {format,edit,draft,steps,unsupported:/背景音乐|配乐|自定义音轨|克隆声音/.test(positive)};
}

// Follow-ups can operate on a saved edition without regenerating its text or art.
export function followup(input:string){
  const text=input.replace(/[，。！、\s]/g,"");
  if(!/^(?:请|帮我|给|把|为|将|用|给我|这|当前|刚才|上面|个|一|条|篇|份|的|它|图文|作品|视频|加上|加|做|生成|导出|制作|转成|转|成|中文|旁白|配音|有声|mp4|交给|打开|剪映|继续|剪辑|再|并|然后|到|送到|发到|小红书|存入|存到|存为|存|草稿箱|草稿|上传|保存|去)+$/i.test(text))return;
  const plan=planProduction(text);
  if(plan.format==="images"&&!plan.draft)return;
  return plan;
}
