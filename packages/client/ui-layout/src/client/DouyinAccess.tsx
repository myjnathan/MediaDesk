/** Read-only profile verification. Website login and a developer app grant are independent. */
import { useEffect, useState } from 'react'

const notices = {
  supported:'仅适用于已配置开放平台授权的设备。核对时将使用钥匙串中的授权向抖音查询昵称。',
  missing:'未取得本机授权。可继续使用右侧官网，无需配置开放平台。',
  expired:'开放平台授权已过期，请在原授权应用中重新授权。',
  scope:'未授权读取公开资料，请核对应用权限。',
  mismatch:'授权账号与返回的账号不同，已停止核对。',
  busy:'另一项目正在核对开放平台授权。',
  error:'暂时无法核对，请检查网络后重试。',
  checking:'正在核对授权…',
}
type Status = { state:keyof typeof notices | 'unsupported' } | { state:'ready';name:string }
type Bridge = { mediaDeskDouyin?:(op:'status'|'verify') => Promise<Status> }

/** The check never submits a draft or changes the website account. */
export function DouyinAccess() {
  const bridge = (window as Window & Bridge).mediaDeskDouyin
  const [result,show] = useState<Status>()
  useEffect(() => {
    if (!bridge) return
    let live = true
    void bridge('status').then((value) => { if (live) show(value) }, () => { if (live) show({ state:'error' }) })
    return () => { live = false }
  },[bridge])
  if (!bridge || !result || result.state === 'unsupported') return null
  const check = async () => {
    show({ state:'checking' })
    try { show(await bridge('verify')) } catch { show({ state:'error' }) }
  }
  return <details>
    <summary>抖音开放平台 · 只读授权</summary>
    <p role="status">{result.state === 'ready' ? '已核对开放平台账号 · ' + result.name : notices[result.state]}</p>
    <small>独立于网页登录，不会发布。</small>
    <button type="button" disabled={result.state === 'checking'} onClick={() => { void check() }}>核对抖音授权</button>
  </details>
}
