// Opt into producing files only for a creation request, never for a discussion or edit.
const NO_IMAGE = /(?:不要|不用|不需要|无需|别|不|勿|禁止)(?:(?:再|要)?(?:加|做|配|带|放|用)(?:任何)?(?:配图|图片|插图|图)|(?:任何)?(?:配图|图片|插图))/;
const NEGATED_CREATE = /(?:别|不要|不用|不需要|无需|不做|不)(?:再|要)?(?:做|生成|制作|创作|写|出)(?:一|个|篇|份|组|条|套|下)*(?:小红书|红书|图文|帖子|笔记|图解|配图|视频|短片)/;

export function wantsStory(text: string) {
  if (NO_IMAGE.test(text) || NEGATED_CREATE.test(text)) return false;
  if (/^\/|怎么|如何|建议|评价|分析一下|先别|不要(?:生成|制作|创作|写)|润色|改写|修改|翻译|原文|记住|忘掉|公众号|长文|脚本|只要文案|纯文字|不配图|不要图|[?？]\s*$/.test(text)) return false;
  if (!/制作|生成|做[个篇一份组条]|创作|帮我写|写[个一篇份条]|给我|出一|整理成|做成/.test(text)) return false;
  return /图文|小红书(?:笔记|帖子)?|四张图|三张示意图|三张示例照片|三分构图教程|留白构图教程|图解|配图|无声短片|卡片视频/.test(text);
}

// Non-mutating questions about an open draft must be answered without editing,
// replacing or closing it. Explicit hold phrases always count; bare questions
// only when they ask about changing/removing the current content.
const consultHold = /先不要改|先别改|先不动|暂不修改|只讨论|仅讨论|不要精简|会删掉什么|删掉哪些|不要(?:改|修改|动|重写|覆写)(?:原稿|当前|草稿|文案|文字)?/;
const consultTopic = /精简|修改|改稿|改写|删|调整|优化|改标题|改配文|改文案|影响|变化|会怎么|会删|会改|能不能|可不可以|能否|要不要|如果|假如/;

export function isConsultation(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (consultHold.test(trimmed)) return true;
  return /[?？]\s*$/.test(trimmed) && consultTopic.test(trimmed);
}

export function consultationReply(text: string, hasDraft: boolean, bilingualOpen: boolean): string | null {
  if (!hasDraft || !isConsultation(text)) return null;
  return bilingualOpen
    ? "只做讨论，未改动当前双语版本；需要修改时请直接说明目标卡片或文案。"
    : "只做讨论，未改动当前草稿；需要修改时请直接说明目标卡片或文案。";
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


export const offlineRe = /(?:别|不要|不需要|不用|不必|不想|不能|无法|没法|禁止|无需|不许|不|勿|请勿|严禁)(?:再|去|走|用|要)?(?:联网|连网|上网|外网|网络|上传|外传)|(?<!不要|不用|不需要|无需|不必|不想|不能|无法|没法|禁止|不许|不|勿|请勿|严禁|别)(?:关闭|关掉|禁用)(?:联网|连网|上网|外网|网络|上传|外传)|(?:离线|断网|无网|无网络|没网|没有网|没网络|脱机|仅限本机|仅本机|纯本机|只在本机|不上网|不外搜|(?<![A-Za-z-])offline(?![A-Za-z-]))|(?:(?:仅|纯|只在|在|用)本地|本地(?=(?:先)?(?:整理|处理|润色|改写|编辑|生成|制作|完成|执行|运行|保存|继续|修改|校对|清理|翻译|模式|离线|操作|计算|检索|搜索|预览|导出|打开|读取|清单|核对)))/i;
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
