/** Route authoring to the studio even when the model requests a desktop program. */
import type { Agent } from '@deepseek-ai/dsh-agent'

const studio = /media\s*desk|我的工作室|本工作室|当前工作室|工作室内|右侧(?:创作|作品|文案|编辑|预览)|创作区|作品库|资料库/i
const projects = /新项目|(?:建|开|创|切|换|进入|管理|查看|重命名|删除|添加|编辑).{0,24}(?:项目|工作室)|项目.{0,20}(?:建|切换|导入|填|写|改|打开)/
const writing = /填稿|改稿|写稿|导入|当前(?:稿件|作品|项目)|本项目/
const changes = /(?:填写|填入|写入|保存|修改|更新|编辑|添加|附上|插入|创建|新建|生成).{0,24}(?:文案|稿件|作品|标题|正文|话题|素材|配图|图片|视频|资料|草稿|文章|笔记|图文)/
const english = /(?:create|new|switch|open|edit|import|fill).{0,28}(?:project|workspace|draft|post|media|assets)/i
const desktopApps = /剪映|达芬奇|快剪辑|访达|浏览器|电脑版微信|创作者(?:中心|后台)|官网|其他(?:应用|软件)|外部(?:应用|软件)/
const namedApps = /quicktime|capcut|final\s*cut|premiere|davinci|photoshop|keynote|office|excel|finder|chrome|safari|firefox|\.app\b/i
const operation = /打开|启动|使用|操作|用|到|在|进入|切换|控制|检查|查看|读取|播放|剪辑|截屏|截图|点击|导入|导出|\b(?:use|open|inspect|in|launch|check|play|edit)\b/i

function external(text: string) {
  if (/(?:使用|用|在|打开|启动|操作)\s*[A-Za-z][\w .+-]{1,40}(?:中|里|上|新建|创建|导入|打开|编辑)/.test(text)) return true
  return (desktopApps.test(text) || namedApps.test(text)) && operation.test(text)
}

/** Only an explicit human change of target can end an internal task across follow-up turns. */
export function studioTask(agent: Agent): boolean {
  const messages = agent.session.deriveMessages()
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message?.role !== 'user' || message.source.kind !== 'user') continue
    const text = message.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
    if (studio.test(text)) return true
    for (const clause of text.split(/[，,。；;\n]/)) {
      if (external(clause)) return false
      if (projects.test(clause) || changes.test(clause) || writing.test(clause) || english.test(clause)) return true
    }
  }
  return false
}
