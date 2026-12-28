/** The developer's approved website owns the code exchange. This client never receives its secret. */
export type DouyinResult =
  | { state:'missing' | 'scope' | 'expired' | 'mismatch' | 'error' }
  | { state:'ready'; name:string }

function object(value:unknown): value is Record<string,unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function field(value:unknown): value is string {
  return typeof value === 'string' && /^[!-~]{1,2048}$/.test(value)
}
async function parse(response:Response) {
  if (!response.ok || response.redirected) return
  const value:unknown = await response.json()
  if (object(value) && object(value.data)) return value.data
}

/** Renew on an explicit account check, then confirm the profile. Never return provider payloads. */
export async function verifyDouyin(grant:unknown, send:typeof fetch):Promise<DouyinResult> {
  if (!object(grant) || !field(grant.client_key) || !field(grant.refresh_token) || !field(grant.open_id)) return { state:'missing' }
  try {
    const body = new FormData()
    body.set('client_key', grant.client_key)
    body.set('refresh_token', grant.refresh_token)
    const options = { method:'POST', redirect:'error', credentials:'omit', signal:AbortSignal.timeout(10000) } as const
    const token = await parse(await send('https://open.douyin.com/oauth/refresh_token/', { ...options,body }))
    if (token?.error_code === 10010) return { state:'expired' }
    if (!token || token.error_code !== 0 || !field(token.access_token)) return { state:'error' }
    if (token.open_id !== grant.open_id) return { state:'mismatch' }
    if (typeof token.scope !== 'string' || !token.scope.split(/[,\s]+/).includes('user_info')) return { state:'scope' }
    const profile = await parse(await send('https://open.douyin.com/oauth/userinfo/', {
      ...options,headers:{ 'Content-Type':'application/json','access-token':token.access_token },
      body:JSON.stringify({ open_id:grant.open_id }),
    }))
    if (!profile || profile.error_code !== 0) return { state:'error' }
    if (profile.open_id !== grant.open_id) return { state:'mismatch' }
    if (typeof profile.nickname !== 'string' || !profile.nickname.trim()) return { state:'error' }
    return { state:'ready', name:profile.nickname.slice(0,80) }
  } catch { return { state:'error' } }
}
