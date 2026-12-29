/** First-party tasks are available even when the desktop has no optional apps. */
import type { StudioPlugins } from './studio-plugins.ts'
import { feishu } from './studio-extensions-feishu.ts'
import { writeDocument } from './studio-extensions-word.ts'
import { constants } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const services = [
  ['local','项目资料','查找本项目导出的文件名、笔记和字幕。','本机可查'],
  ['files','自选资料源','给一组文稿命名，按关键词检索并保留文件和行号。','待授权'],
  ['github','GitHub','只读取公开仓库的简介、主页与默认分支。','公开查询'],
  ['feishu','飞书','限定一份云文档的正文，只读授权十分钟。需自行提供有效令牌。','待授权'],
  ['dingtalk','钉钉','暂未提供组织授权。','未提供'],
  ['wecom','企业微信','暂未提供企业授权。','未提供'],
  ['email','邮箱','暂未提供邮箱授权。','未提供'],
  ['baidu-drive','百度网盘','暂未提供云盘授权。','未提供'],
  ['pkulaw','北大法宝','暂未提供数据库授权。','未提供'],
] as const

function catalog() {
  const skills = [
    { id:'docx', name:'Word 文档', description:'导入文字或使用当前稿，核对差异，将正文与配图另存为 Word。',dependency:'本机可运行' },
    { id:'facts', name:'数字复核', description:'比较来源和文稿中的数字与单位，定位有差异的行。',dependency:'本机可运行' },
  ]
  const suites = [{ id:'documents',name:'文档与数据',description:'核对数字、校订正文，生成一份带图的 Word 文件。',skillIds:['docx','facts'] }]
  const connectors = services.map(([id,name,description,status])=>({ id,name,description,status,dependency:description }))
  return { ok:true,skills,suites,connectors }
}

async function readBounded(path: string, max: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > max) throw Error('Unavailable document')
    const data = Buffer.alloc(stat.size)
    const result = await file.read(data, 0, stat.size, 0)
    return data.subarray(0, result.bytesRead).toString('utf8')
  } finally { await file.close() }
}
const owned = /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(txt|md|srt|vtt|docx|pptx|xlsx|pdf|png|mp4)$/
async function search(root: string, needle: string) {
  if (!(await lstat(root)).isDirectory()) throw Error()
  const hits: string[] = []
  const entries = await readdir(root, { withFileTypes: true })
  for (const file of entries.filter(f => f.isFile() && owned.test(f.name)).slice(0,400)) {
    const text = /\.(txt|md|srt|vtt)$/.test(file.name) ? await readBounded(join(root,file.name),262144).catch(() => '') : ''
    const at = text.toLowerCase().indexOf(needle.toLowerCase())
    if (at >= 0 || file.name.toLowerCase().includes(needle.toLowerCase())) hits.push(file.name + '\n' + text.slice(Math.max(0,at - 64),at + 170))
    if (hits.length === 8) break
  }
  return hits.join('\n\n') || '未找到匹配副本。请先在资料中导出小型 TXT、Markdown 或字幕，再用正文关键词查询。'
}
async function github(repo: string) {
  if (!/^[a-z\d][a-z\d-]{0,38}\/[a-z\d_][a-z\d_.-]{0,99}$/i.test(repo)) return { ok: false, error: '请输入所有者/仓库名。' }
  const res = await fetch('https://api.github.com/repos/' + repo, {
    headers: { 'User-Agent': 'MediaDesk-public-preview', Accept: 'application/vnd.github+json' },
    redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(9000),
  })
  if (!res.ok) return { ok: false, error: '未读到公开仓库，请核对名称和网络，或稍后再试。' }
  const data = await res.json() as Record<string,unknown>
  if (typeof data.full_name !== 'string' || data.full_name.toLowerCase() !== repo.toLowerCase() || data.private !== false) throw Error()
  return { ok: true, text: [data.full_name,data.description,data.html_url,data.default_branch].filter(x => typeof x === 'string').join('\n').slice(0,1400) }
}
/** @param payload - Explicit catalog request. @param root - Project export folder.
 * @param manager - Available in packaged Alca only.
 * @returns Public data or actionable limits. */
export async function extensions(payload: unknown, root: string, manager?: StudioPlugins) {
  if (!payload || typeof payload !== 'object') return { ok: false }
  const data = payload as Record<string,unknown>
  const { op,id,query } = data
  try {
    const profile = join(root,'../../harness/profiles/desktop')
    if (op === 'list') return { ...catalog(), ...manager?.list(profile) }
    if (op === 'plugin' && manager) return await manager.request(profile, data)
    if (op === 'export' && id === 'docx') return await writeDocument(data,root)
    if (id === 'feishu') return await feishu(data,root)
    const service = services.find(row => row[0] === id)
    if (!service) return { ok: false, error: '未知连接器。' }
    if (service[3] === '未提供') return { ok:false,error:service[2] }
    if (op === 'test' && id === 'local') {
      const files = await readdir(root,{ withFileTypes:true }).catch(() => [])
      return { ok:true,text:'当前项目可见副本 ' + String(files.filter(x => x.isFile() && owned.test(x.name)).length) + ' 份。' }
    }
    if (op === 'test' && id === 'github') return await github('octocat/Hello-World')
    if (op === 'query' && typeof query === 'string' && query.trim() && query.length <= 160) {
      if (id === 'github') return await github(query.trim())
      if (id === 'local') return { ok: true, text: await search(root,query.trim()) }
    }
  } catch {
    return { ok:false,error:op === 'export' ? '未能导出，请检查标题、正文、配图大小及本机可用空间，修正后重试。' : '未能读取，请核对资源是否存在、权限或网络状态。' }
  }
  return { ok: false, error: '请检查所选服务和查询内容。' }
}

