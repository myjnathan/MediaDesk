/** Desktop-owned catalog, documents and narrowly scoped read requests. */
type Entry = { id: string; name:string; description:string }
type Skill = Entry & { dependency:string }
type Suite = Entry & { skillIds:string[] }
type Connector = Entry & { status:string }
type Plugin = { name:string; version:string; source:string; enabled:boolean; unavailable:boolean }
/** One catalog snapshot. Credentials and document text do not belong here. */
export type Listing = { skills:Skill[];suites:Suite[];connectors:Connector[];plugins?:Plugin[];pending?:string;pluginError?:string }
type Reply = Partial<Listing> & { ok:boolean;file?:string;text?:string;error?:string;grant?:string;until?:number }
type Bridge = Window & { mediaDeskExtensions?: (request: object)=>Promise<Reply> }

/** @param payload - User-requested operation. @returns The desktop response, or a safe error message. */
export async function extensionRequest(payload: object): Promise<Reply> {
  const bridge = (window as Bridge).mediaDeskExtensions
  if (!bridge) throw Error('请在 Alca 桌面客户端中打开此工具。')
  const reply = await bridge(payload).catch(()=>{ throw Error('工作室未响应，请重试。') })
  if (!reply.ok) throw Error(reply.error || '未完成操作，请重新检查。')
  return reply
}

/** @param error - Rejected request. @returns A readable reason. */
export function reason(error:unknown):string {
  return error instanceof Error ? error.message : '暂时无法读取，请重试。'
}
