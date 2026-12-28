/** Optional personal Douyin grant, provisioned separately by an authorized website application. */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { DESKTOP_IPC } from './ipc.ts'
import { verifyDouyin, type DouyinResult } from './studio-douyin.ts'

async function verify():Promise<DouyinResult> {
  let grant:unknown
  try {
    const { stdout } = await promisify(execFile)('/usr/bin/security', [
      'find-generic-password','-s','com.myjnathan.mediadesk.douyin.oauth','-a','user_info','-w',
    ], { encoding:'utf8', maxBuffer:16384, timeout:15000,env:{} })
    grant = JSON.parse(stdout)
  } catch { return { state:'missing' } }
  return verifyDouyin(grant,fetch)
}

/** Only the product foreground may request a check. No IPC accepts tokens, URLs or account identifiers. */
export function installDouyinAccess(assertSender:(event:IpcMainInvokeEvent)=>void):void {
  let pending:Promise<DouyinResult> | undefined
  ipcMain.handle(DESKTOP_IPC.studioDouyin, async (event, op:unknown) => {
    assertSender(event)
    if (process.platform !== 'darwin') return { state:'unsupported' }
    if (op === 'status') return { state:'supported' }
    if (op !== 'verify') return { state:'error' }
    if (pending) return { state:'busy' }
    pending = verify()
    try {
      const result = await pending
      assertSender(event)
      return result
    } finally { pending = undefined }
  })
}
