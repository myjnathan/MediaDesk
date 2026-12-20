// Opt into producing files only for a creation request, never for a discussion or edit.
export function wantsStory(text: string) {
  if (/^\/|怎么|如何|建议|评价|分析一下|先别|不要(?:生成|制作|创作|写)|润色|改写|修改|翻译|原文|记住|忘掉|公众号|长文|脚本|只要文案|纯文字|不配图|不要图|[?？]$/.test(text)) return false;
  if (!/制作|生成|做[个篇一份组条]|创作|帮我写|写[个一篇份条]|给我|出一|整理成|做成/.test(text)) return false;
  return /图文|小红书(?:笔记|帖子)?|四张图|三张示意图|三张示例照片|三分构图教程|留白构图教程|图解|配图|无声短片|卡片视频/.test(text);
}
export function wantsReel(text: string) {
  return !/(?:不要|不用|无需|不做|不转).{0,5}(?:视频|短片)/.test(text) &&
    /无声短片|卡片视频|转(?:成|为)?(?:一条)?(?:短)?视频|(?:生成|制作|做成|附上|再做)(?:一个|一条)?(?:短)?视频/.test(text);
}

// Only intercept complete control utterances. A greeting followed by a brief still creates.
export function localReply(input:string){
  const text=input.trim().toLowerCase().replace(/[，,。！!？?～~\s]/g,"").replace(/^muse|muse$/g,"");
  if(/^(你好呀?|您好|嗨|在吗|哈[喽啰]|早上好|晚上好|hi|hello|hey)$/.test(text))
    return "你好，我是 Muse。告诉我想讲什么、给谁看，我可以做成图文或短片。";
  if(/^(帮助|怎么用|怎么使用|你能做什么|你会什么|你是谁|功能介绍|help)$/.test(text))
    return "告诉我主题和读者，或从扩展选一份文稿。想要短片就加上「转视频」，想要本机编码就写「生成 MP4」。";
  if(/^(怎么|如何|在哪|在哪里)(保存|导出|转成?|生成)(作品|视频|mp4|短片)?$/.test(text))
    return "成品会自动入库。用「保存作品」核对文件，或在右侧点「导出 MP4」生成无声视频和字幕。";
  if(/^(怎么|如何|在哪|在哪里)(发布|发到|上传到)(小红书)?$/.test(text))
    return "在作品右侧点「准备图文」或「导出 MP4」，再打开小红书核对账号，手动上传和发布。";
  if(!offlineRe.test(input.replace(/\s/g,"")))return "";
  const [head,body]=splitIntent(input);
  if(!editRe.test(head))return "已保持离线。可以使用下方示例，或粘贴原文做本地整理。";
  return body?"已在本机整理标点和空格。\n"+cleanText(body):"请在冒号或换行后粘贴原文，我会在本机整理标点和空格。";
}


export const offlineRe = /(?:别|不要|不需要|不用|不必|不想|不能|无法|没法|禁止|无需|不许|不|勿|请勿|严禁|关闭|关掉|禁用)(?:再|去|走|用|要)?(?:联网|连网|上网|外网|网络|上传|外传)|(?:离线|断网|无网|无网络|没网|没有网|没网络|脱机|仅限本机|仅本机|纯本机|只在本机|不上网|不外搜|offline)|(?:仅|纯|只在|在|用)?本地(?!(?:生活|美食|探店|商家|特色|风味|文化|旅游|景点|人|话|化|市场|服务|店铺|小吃|特产))/i;
const editRe = /润色|改写|校对|纠错|精简|清理|改标点|修标点|去空格|标点|空格|整理(?:一下|下)?(?:这段|原文|文字|文案|文本|标点)/;
const punctMap: Record<string, string> = { ",": "，", "!": "！", "?": "？", ";": "；", ":": "：" };

function splitIntent(raw: string): [string, string] {
  const colon = raw.match(/^([^\n\r]{1,60}?)[:：]\s*([\s\S]+)$/);
  if (colon && (editRe.test(colon[1] ?? "") || offlineRe.test(colon[1] ?? ""))) return [colon[1] ?? "", (colon[2] ?? "").trim()];
  const nl = raw.match(/^([^\n\r]+)[\r\n]+\s*([\s\S]+)$/);
  if (nl && (editRe.test(nl[1] ?? "") || offlineRe.test(nl[1] ?? ""))) return [nl[1] ?? "", (nl[2] ?? "").trim()];
  const quote = raw.match(/^([\s\S]*?)[“"「『]([\s\S]+?)[”"」』]([\s\S]*)$/);
  const around = quote ? `${quote[1] ?? ""} ${quote[3] ?? ""}`.trim() : "";
  if (quote && (editRe.test(around) || offlineRe.test(around))) return [around, (quote[2] ?? "").trim()];
  return [raw, ""];
}

function cleanText(input: string): string {
  return input
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .replace(/[\t \u3000]+/g, " ").trim()
        .replace(/(?<=[\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])/g, "")
        .replace(/ +([,.;:!?])/g, "$1").replace(/ *([，。！？；：、（）《》“”]) */g, "$1")
        .replace(/([,!?;:])\1+/g, "$1")
        .replace(/(?<=[\u4e00-\u9fff，。！？；：、])[,!?;:]/g, (p) => punctMap[p] ?? p)
        .replace(/(?<=[\u4e00-\u9fff])\.(?!\d|\.)/g, "。")
        .replace(/ *([，。！？；：、]) */g, "$1").replace(/([，。！？；：、])\1+/g, "$1")
        .replace(/[，、]+([。！？；])/g, "$1"),
    )
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
