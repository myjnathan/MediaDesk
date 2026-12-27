/** A short-lived read grant can name one document in one project. No credential is written to disk. */
import { randomUUID } from 'node:crypto'
type Grant = { root:string; doc:string; token:string; until:number; timer:NodeJS.Timeout; cancellation:AbortController }
const grants = new Map<string, Grant>()

function revoke(key:string) {
  const entry = grants.get(key)
  if (!entry) return
  clearTimeout(entry.timer)
  grants.delete(key)
  entry.cancellation.abort()
  entry.token = ''
}

const expired = {ok:false,error:'没有有效的文档授权。请检查文档 ID 并重新允许本次只读查询。'}

/**
 * Read only the selected document, from a fixed host without redirects or cookies.
 * @param data - Grant, query or revocation request.
 * @param root - Scope of the current desktop workspace.
 * @returns Opaque grant, plain text, or actionable denial.
 */
export async function feishu(data:Record<string,unknown>,root:string) {
  const {op,query,token,consent,grant} = data
  if (op === 'grant') {
    if (consent !== true || typeof token !== 'string' || !/^[A-Za-z0-9._~-]{8,2048}$/.test(token)
      || typeof query !== 'string' || !/^[A-Za-z0-9_-]{6,96}$/.test(query)) return expired
    if (grants.size >= 4) return { ok:false, error:'请先断开先前的授权，或十分钟后再试。' }
    const key = randomUUID()
    const until = Date.now() + 600000
    grants.set(key,{ root,doc:query,token,until,cancellation:new AbortController(),timer:setTimeout(()=>{ revoke(key) },600000).unref() })
    return {ok:true,grant:key,until}
  }
  if (typeof grant !== 'string') return expired
  const entry = grants.get(grant)
  if (!entry || entry.root !== root) return expired
  if (op === 'revoke') { revoke(grant); return {ok:true} }
  if (entry.until <= Date.now()) { revoke(grant); return expired }
  if (entry.doc !== query || (op !== 'test' && op !== 'query')) return expired
  try {
    const res = await fetch('https://open.feishu.cn/open-apis/docx/v1/documents/' + entry.doc + '/raw_content',{
      headers:{ Authorization:'Bearer ' + entry.token, Accept:'application/json' },
      redirect:'error', credentials:'omit', signal:AbortSignal.any([entry.cancellation.signal,AbortSignal.timeout(9000)]),
    })
    if (!res.ok) { revoke(grant); return expired }
    const reader = res.body?.getReader()
    if (!reader) throw Error()
    let total = 0
    const chunks: Uint8Array[] = []
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      total += chunk.value.byteLength
      if (total > 1024*1024) {
        await reader.cancel()
        return {ok:false,error:'文档超过 1 MiB，请导出需要的部分后通过自选资料源读取。'}
      }
      chunks.push(chunk.value)
    }
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {code?:number;data?:{content?:unknown}}
    if (entry.until <= Date.now() || grants.get(grant) !== entry || result.code !== 0 || typeof result.data?.content !== 'string') {
      revoke(grant)
      return expired
    }
    const body = result.data.content.trim()
    if (!body) return {ok:false,error:'该文档没有可读取的纯文字。'}
    if (op === 'test') return {ok:true,text:'已验证这份文档的只读权限。'}
    return {ok:true,text:body.slice(0,8000) + (body.length > 8000 ? '\n（仅预览前 8000 个字符）' : '')}
  } catch { return {ok:false,error:'未读取文档。请确认网络和授权后重试。'} }
}
