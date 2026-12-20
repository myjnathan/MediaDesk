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
  return "";
}
