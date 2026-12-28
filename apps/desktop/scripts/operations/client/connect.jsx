import React from 'react'
import { cancelImport, importAccount, networkAllowed, prepareImport, useDesk } from './desk.js'
import { Dialog } from './ui.jsx'

const setup = {
  missing: '没有找到可用的 Monid。可识别标准 npm 全局安装位置中的 @monid-ai/cli。也可以取消后用 CSV 导入。',
  nokey: 'Monid 尚未授权。请在自己的命令行工具中完成授权，或取消并使用 CSV。',
  error: '无法确认 Monid 连接，请检查授权和网络。未发起付费导入。',
}

export function MonidImport() {
  const [open, setOpen] = React.useState(false)
  const account = useDesk(s => s.state?.accounts.find(row => row.id === s.accountId))
  if (account && (account.archived || !['小红书', '抖音', 'B站', 'TikTok', 'Instagram', 'X'].includes(account.platform))) return null
  return <>
    <button type="button" className="md-btn" onClick={() => setOpen(true)}>Monid 导入</button>
    {open && <ConnectDialog key={account?.id} account={account} close={() => setOpen(false)} />}
  </>
}

function ConnectDialog({ account, close }) {
  const [text, setText] = React.useState(account?.url || '')
  const [own, setOwn] = React.useState(false)
  const [checking, setChecking] = React.useState(false)
  const [pending, setPending] = React.useState(null)
  const [message, setMessage] = React.useState('')
  const [style, setStyle] = React.useState(false)
  const [covers, setCovers] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const active = React.useRef(true)
  const ticket = React.useRef(null)
  React.useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      if (ticket.current) void cancelImport(ticket.current)
    }
  }, [])
  const check = async () => {
    if (checking || !text.trim() || !own) return
    setChecking(true)
    setMessage('')
    try {
      const result = await prepareImport({ accountId: account?.id, text, own })
      if (!active.current) {
        if (result.ticket) void cancelImport(result.ticket)
        return
      }
      if (result.ticket) {
        ticket.current = result.ticket
        setPending(result)
      } else setMessage(setup[result.state] || setup.error)
    } catch (err) {
      setMessage(err.message)
    } finally { setChecking(false) }
  }
  const confirm = async () => {
    if (busy || !pending || ticket.current !== pending.ticket) return
    ticket.current = null
    setBusy(true)
    try {
      await importAccount({ accountId: account?.id, ticket: pending.ticket, own, acceptCharge: true, style, covers })
      close()
    } catch (err) {
      setMessage(err.message + ' 如已提交，请先核对服务商账单再决定是否重试。')
      setPending(null)
    } finally { setBusy(false) }
  }
  const enabled = networkAllowed()
  return <Dialog title="导入本人账号 · Monid 按次计费" onClose={close} width={510}>
    <div className="md-form">
      <p>仅使用你已安装并授权的 Monid，读取本人账号最近最多 20 条公开作品和互动数据。不会安装工具或代发作品。</p>
      {!enabled ? <p role="status">请先关闭此窗口，在运营区顶部启用联网与模型。也可以直接在复盘中导入文件。</p> : pending ? <>
        <strong>{pending.platform} · {pending.url}</strong>
        <p>账号标识会发送至 Monid 和数据服务商。本次最多调用 {pending.calls} 次计费接口，实际费用按服务商账单结算。部分读取失败也可能计费。此确认仅两分钟有效。</p>
        <label><input type="checkbox" disabled={busy} checked={covers} onChange={event => setCovers(event.target.checked)} /> 同时从作品的图片地址下载封面</label>
        <label><input type="checkbox" disabled={busy} checked={style} onChange={event => setStyle(event.target.checked)} /> 发送内容至已配置模型提炼风格，另计模型用量</label>
      </> : <>
        <label className="md-field">本人账号主页链接
          <input type="text" maxLength={2048} disabled={checking} value={text} onChange={event => setText(event.target.value)} placeholder="小红书、抖音、B站、TikTok、Instagram 或 X" />
          <small>检查时会解析分享链接、调用本机 Monid 查询授权和余额。此步骤不会读取作品。</small>
        </label>
        <label><input type="checkbox" checked={own} disabled={checking} onChange={event => setOwn(event.target.checked)} /> 我确认这是我的账号，同意检查连接</label>
      </>}
      {message && <p role="alert">{message}</p>}
      {busy && <p role="status">已提交本次导入，关闭窗口不会撤销扣费。</p>}
      <div className="md-form-foot">
        <button type="button" className="md-btn" onClick={close}>{busy ? '关闭' : '取消'}</button>
        {enabled && (pending
          ? <button type="button" className="md-btn is-primary" disabled={busy} onClick={confirm}>{busy ? '正在导入…' : '确认本次付费导入'}</button>
          : <button type="button" className="md-btn is-primary" disabled={checking || !own || !text.trim()} onClick={check}>{checking ? '正在检查…' : '检查连接与账号'}</button>)}
      </div>
    </div>
  </Dialog>
}
