/** Manage local website identities. Only the site can establish a login. */
import { useEffect, useRef, useState } from 'react'
import { DouyinAccess } from './DouyinAccess.tsx'
import css from './Publish.module.css'
import account from './CreatorAccounts.module.css'

type Directory = { kind: 'accounts'; current: string; canShare: boolean; options: { id: string; name: string }[] }
type Reply = Directory | { kind: 'error' | 'manual' | 'cleared'; message: string }
type AccountsBridge = { mediaDeskPlatforms?: (request: object) => Promise<Reply> }

export function CreatorAccounts({ platform, disabled, onBinding, allowClear = false }: {
  platform: string
  disabled: boolean
  onBinding?:(pending:boolean)=>void
  allowClear?: boolean
}) {
  const [directory, set] = useState<Directory>()
  const [panel, show] = useState<'manage' | 'clear'>()
  const [sharing, share] = useState(false)
  const [name, edit] = useState('')
  const [busy, working] = useState(false)
  const [notice, report] = useState('')
  const sequence = useRef(0)
  const alive = useRef(true)
  useEffect(() => () => {
    alive.current = false
    sequence.current += 1
  }, [])
  const current = directory?.options.find(o => o.id === directory.current)
  const blocked = busy || disabled
  const request = async (action: object) => {
    const token = ++sequence.current
    onBinding?.(true)
    working(true)
    report('')
    try {
      const bridge = (window as Window & AccountsBridge).mediaDeskPlatforms
      if (!bridge) {
        if (alive.current && token === sequence.current) report('请在桌面客户端管理账号')
        return
      }
      const result = await bridge({ platform, ...action })
      if (!alive.current || token !== sequence.current) return
      if (result.kind === 'accounts') {
        set(result)
        share(false)
        edit('')
      } else {
        report(result.message)
        if (result.kind === 'cleared') show(undefined)
      }
    } catch {
      if (alive.current && token === sequence.current) report('无法核对账号，请重新打开账号中心')
    } finally {
      if (token === sequence.current) {
        if (alive.current) working(false)
        onBinding?.(false)
      }
    }
  }
  const toggle = (next: 'manage' | 'clear') => {
    report('')
    if (panel === next) { show(undefined); return }
    show(next)
    set(undefined)
    void request({ op: 'accounts' })
  }
  return <div className={account.center}>
    <div className={css.row}>
      <button type="button" disabled={blocked} aria-expanded={panel === 'manage'}
        onClick={() => { toggle('manage') }}>账号中心</button>
      {allowClear && <button type="button" disabled={blocked} aria-expanded={panel === 'clear'}
        onClick={() => { toggle('clear') }}>清除登录</button>}
      {!panel && current && <small>{current.name}</small>}
    </div>
    {panel === 'manage' && current && directory && <div className={account.body}>
      <strong>当前账号 · {current.name}</strong>
      <small>默认账号和新增账号可跨项目复用。项目独立账号仅用于本项目。切换只影响本项目，原登录保留。</small>
      <div className={css.row}>
        {directory.options.map(o => <button key={o.id} type="button" disabled={blocked || o.id === directory.current}
          aria-pressed={o.id === directory.current} onClick={() => {
            void request({ op: 'account-bind', account: o.id, expected: directory.current })
          }}>{o.name}</button>)}
      </div>
      {sharing ? <>
        <small>其他项目可选择这个登录。切换身份或清除登录会影响所有使用它的项目。原来的网页数据保留在本项目，今后选择独立账号将使用新登录。</small>
        <div className={css.row}>
          <input aria-label="共享备注" maxLength={32} placeholder="输入共享备注" value={name} disabled={blocked}
            onChange={(event) => { edit(event.target.value) }} />
          <button type="button" disabled={blocked} onClick={() => { share(false); edit('') }}>取消</button>
          <button type="button" disabled={blocked || !name.trim()} onClick={() => {
            void request({ op: 'account-share', name, expected: directory.current, confirmed: true })
          }}>确认共享</button>
        </div>
      </> : <>
        {directory.canShare && <div className={css.row}>
          <button type="button" disabled={blocked} onClick={() => { share(true); edit('') }}>将当前登录用于其他项目</button>
        </div>}
        <div className={css.row}>
          <input aria-label="账号备注" maxLength={32} placeholder="新账号备注" value={name} disabled={blocked}
            onChange={(event) => { edit(event.target.value) }} />
          <button type="button" disabled={blocked || !name.trim()}
            onClick={() => { void request({ op: 'account-create', name, expected: directory.current }) }}>新增并使用</button>
        </div>
        <small>备注仅保存在本机。新增后请进入后台登录，并在官网核对身份。</small>
      </>}
      {platform === 'douyin' && <DouyinAccess />}
    </div>}
    {panel === 'clear' && <div className={account.body}>
      {current && <p>清除「{current.name}」的网页登录和本地网页数据？{current.id === 'project'
        ? '只影响本项目。' : '会影响所有使用此账号的项目。'}请先保存官网草稿，浏览器和官方授权不受影响。</p>}
      <div className={css.row}>
        <button type="button" disabled={busy} onClick={() => { show(undefined); report('') }}>取消</button>
        {current && <button type="button" disabled={blocked}
          onClick={() => { void request({ op: 'clear', account: current.id, confirmed: true }) }}>确认清除</button>}
      </div>
    </div>}
    {busy && <small role="status">正在核对账号…</small>}
    {notice && <p role="status">{notice}</p>}
  </div>
}
