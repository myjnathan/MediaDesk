// dsh-media-desk 浏览器半片：侧栏入口 + main 全局面板。
import React from 'react'
import { AccountAvatar } from './account-avatar.jsx'
import { AccountProfileView, RootAccountsView, accountLabel } from './accounts.jsx'
import { HomeView } from './canvas.jsx'
import { ChatDock } from './chat.jsx'
import { ContentView } from './content.jsx'
import { allowNetwork, captureFiles, captureUrl, dispatchOps, leaveAccounts, loadDesk, setDesk, undo, useDesk } from './desk.js'
import { XDesk } from './xdesk.jsx'
import { InsightsView } from './insights.jsx'
import { StyleView } from './style.jsx'
import { ScheduleView } from './schedule.jsx'
import { ModelButton, ModelPicker } from './modelpick.jsx'
import { SettingsDialog } from './settings.jsx'
import { Studio } from './studio.jsx'
import css from './styles.css'
import { lang, t, useLang } from './i18n.js'
import { Dialog, FormDialog, Icon, IconButton, Toast } from './ui.jsx'


// navKey：同一个中文在别处意思不同（单数的“灵感”“风格”），英文导航另查一条
const NAV = [
  { id: 'home', label: '灵感', navKey: '灵感（导航）' },
  { id: 'content', label: '内容' },
  { id: 'schedule', label: '排期' },
  { id: 'insights', label: '复盘' },
  { id: 'accounts', label: '账号' },
  { id: 'style', label: '风格', navKey: '风格（导航）' },
]

const VIEWS = { xdesk: XDesk, accounts: AccountProfileView, home: HomeView, content: ContentView, schedule: ScheduleView, insights: InsightsView, style: StyleView }

function CaptureNote() {
  const capture = useDesk(s => s.capture)
  const [tab, setTab] = React.useState('text')
  const [text, setText] = React.useState('')
  const [url, setUrl] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const fileInput = React.useRef(null)
  React.useEffect(() => {
    if (!capture) return
    setTab(capture.tab ?? 'text')
    setText('')
    setUrl('')
  }, [capture])
  if (!capture) return null
  const close = () => setDesk({ capture: null })
  const save = async (event) => {
    event.preventDefault()
    setBusy(true)
    if (tab === 'link' && url.trim()) {
      const id = await captureUrl(url.trim(), {accountId:capture.accountId})
      if (id) close()
    } else if (tab === 'quote' || tab === 'text') {
      const value = text.trim()
      if (value) {
        const result = await dispatchOps([{ op: 'add_item', kind: tab === 'quote' ? 'quote' : 'note', title: tab === 'quote' ? value : value.split(/[。！？\n]|[.!?](?=\s|$)/)[0].slice(0, 40), body: tab === 'quote' ? '' : value }], { label: t('记下灵感'), accountId:capture.accountId })
        if (result && !result.errors?.length) close()
      }
    }
    setBusy(false)
  }
  const tabs = [['text', t('笔记')], ['quote', t('金句')], ['link', t('链接')], ['file', t('图片/视频')]]
  return (
    <section className="md-capture-inline" aria-label={t('记下一个灵感')}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && !busy) { event.preventDefault(); close() }
      }}>
      <header><h2>{t('记下一个灵感')}</h2><button type="button" disabled={busy} className="md-btn" onClick={close}>{t('关闭')}</button></header>
      <div className="md-capture-tabs" role="tablist">
        {tabs.map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      <form className="md-form" onSubmit={save}>
        {tab === 'link' ? (
          <label className="md-field">
            <span>{t('链接')}</span>
            <input type="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" />
            <small>{t('会自动读取页面的标题、简介和封面。')}</small>
          </label>
        ) : tab === 'file' ? (
          <button type="button" className="md-dropzone" onClick={() => fileInput.current?.click()}>
            <Icon name="upload" size={22} />
            <span>{t('选择图片或视频')}</span>
            <small>{t('也可以直接把文件拖到灵感墙上')}</small>
            <input ref={fileInput} type="file" hidden multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" onChange={async (e) => { const files = [...e.target.files]; close(); await captureFiles(files,{accountId:capture.accountId}) }} />
          </button>
        ) : (
          <label className="md-field">
            <span>{tab === 'quote' ? t('这句话') : t('想法')}</span>
            <textarea rows={4} autoFocus required value={text} onChange={e => setText(e.target.value)} placeholder={tab === 'quote' ? t('好的选题不是想出来的……') : t('想到什么就写什么，之后再让助手补全。')} />
          </label>
        )}
        {tab === 'file' ? null : (
          <div className="md-form-foot">
            <span style={{ flex: 1 }} />
            <button type="button" className="md-btn" disabled={busy} onClick={close}>{t('取消')}</button>
            <button type="submit" className="md-btn is-primary" disabled={busy}>{busy ? t('保存中…') : t('放到灵感墙')}</button>
          </div>
        )}
      </form>
    </section>
  )
}

export function Desk({ source, onDraft }) {
  const [online, setOnline] = React.useState(false)
  const [ask, setAsk] = React.useState(false)
  const [copying, setCopying] = React.useState(false)
  const authorize = value => {
    allowNetwork(value)
    setOnline(value)
    setAsk(false)
  }
  React.useEffect(() => () => allowNetwork(false), [])
  const importDraft = async () => {
    if (!source || copying) return
    const { title, body, tags, channel } = source
    setCopying(true)
    try {
      const result = await dispatchOps([{
        op: 'add_item', kind: 'note', creationFormat: 'article', title, body, source: channel || '创作稿',
        tags: tags.split(/[\s,，#]+/).filter(Boolean),
      }], { accountId: accountId ?? null, label: '收为灵感' })
      if (result?.creativeWriteCurrent && !result.errors?.length) setDesk({ view: 'home', focusId: null, mode: 'feed' })
    } finally { setCopying(false) }
  }
  // 切换语言时整棵树重新渲染
  useLang()
  const ready = useDesk(s => Boolean(s.state))
  const error = useDesk(s => s.error)
  const view = useDesk(s => s.view)
  const accountId = useDesk(s => s.accountId)
  const account = useDesk(s => s.state?.accounts.find(row => row.id === s.accountId))
  const workspaceEntered = useDesk(s => s.workspaceEntered)
  const workspaceRevision = useDesk(s => s.workspaceRevision)
  const dockOpen = useDesk(s => s.dockOpen)
  const canUndo = useDesk(s => s.canUndo)
  const rootRef = React.useRef(null)
  const [width, setWidth] = React.useState(1600)
  const narrow = width < 1190

  React.useEffect(() => { loadDesk() }, [])
  // 窗口窄的时候对话栏会盖住内容，默认收起，需要时再打开
  React.useEffect(() => {
    if (narrow) setDesk({ dockOpen: false })
  }, [narrow])
  React.useEffect(() => {
    const el = rootRef.current
    if (!el) return undefined
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  React.useEffect(() => {
    const onKey = (event) => {
      if (event.defaultPrevented || !rootRef.current?.contains(event.target)) return
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable
      if ((event.metaKey || event.ctrlKey) && event.key === 'z' && !event.shiftKey && !typing && canUndo) {
        event.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canUndo])

  // 工作区有自己的对话栏
  const focused = useDesk(s => Boolean(s.focusId))
  const showDock = workspaceEntered && dockOpen && !focused
  const Active = workspaceEntered ? VIEWS[view] ?? ContentView : RootAccountsView
  const context = accountId === undefined ? t('全部账号') : accountId === null ? t('未归属') : accountLabel(account)
  return (
    <div className={`md-root ${workspaceEntered ? 'md-workspace' : 'md-account-hub'} ${narrow ? 'is-narrow' : ''} ${width < 780 ? 'is-compact' : ''} ${showDock ? 'has-dock' : ''}`} ref={rootRef}>
      <style>{css}</style>
      <div className="md-ambient" aria-hidden="true"><i /><i /><i /></div>
      <div className="md-main">
        <header className="md-topbar" hidden={focused} data-window-drag="">
          <div className="md-account-context-row">
            {workspaceEntered ? <><button type="button" className="md-btn" onClick={leaveAccounts}>{t('账号列表')}</button><span aria-hidden="true">/</span>{account ? <AccountAvatar account={account} size={28} /> : null}<strong className="md-account-context" title={context}>{context}</strong></> : <strong>{t('账号')}</strong>}
            <span style={{ flex: 1 }} />
            {workspaceEntered && !focused && (source?.title || source?.body) ? <button type="button" className="md-btn is-small" disabled={copying} onClick={importDraft} title={'将创作稿文字复制到' + (accountId ? context : '未归属')}>收为灵感</button> : null}
            <button type="button" className="md-btn is-small" aria-pressed={online} onClick={() => online ? authorize(false) : setAsk(true)}>{online ? '关闭联网与模型' : '启用联网与模型'}</button>
            {canUndo ? <IconButton icon="undo" label={t('撤销上一步')} onClick={undo} /> : null}
            {ready && workspaceEntered ? <ModelButton /> : null}
            <IconButton icon="gear" label={t('设置')} onClick={() => setDesk({ settingsOpen: true })} />
            {workspaceEntered && !showDock ? <button type="button" className="md-open-dock" onClick={() => setDesk({ dockOpen: true })}><Icon name="chat" size={15} />{t('助手')}</button> : null}
          </div>
          {workspaceEntered ? <nav className="md-nav" aria-label={t('工作台导航')}>
            {NAV.map(entry => (
              <button type="button" key={entry.id} className={view === entry.id ? 'is-on' : ''} aria-current={view === entry.id ? 'page' : undefined} onClick={() => setDesk({ view: entry.id, focusId: null })}>{entry.navKey && lang() === 'en' ? t(entry.navKey) : t(entry.label)}</button>
            ))}
            {(!account || account.platform === 'X') && <button type="button" className={view === 'xdesk' ? 'is-on' : ''} aria-current={view === 'xdesk' ? 'page' : undefined} onClick={() => setDesk({ view: 'xdesk', focusId: null })}>X</button>}
          </nav> : null}
        </header>
        {ready && workspaceEntered && !focused ? <CaptureNote /> : null}
        <main className="md-content" hidden={focused} key={`${view}:${String(accountId)}:${workspaceRevision}`}>
          {error ? (
            <div className="md-page"><p className="md-muted">{t('工作台加载失败：{error}', { error })}</p><button type="button" className="md-btn" onClick={loadDesk}>{t('重试')}</button></div>
          ) : ready ? (
            <Boundary resetKey={view} onHome={() => setDesk({ view: 'home', focusId: null })}><Active /></Boundary>
          ) : <div className="md-loading"><span className="md-shimmer">{t('正在铺开灵感…')}</span></div>}
        </main>
        {ready && workspaceEntered ? <Studio onDraft={onDraft} /> : null}
      </div>
      {ready && showDock ? <ChatDock /> : null}
      {ask ? <Dialog width={420} title="启用联网与模型" onClose={() => setAsk(false)}>
        <div className="md-form">
          <p>仅本次进入运营区有效。使用采集、同步、助手或生图时，会向你指定的网站、数据接口或模型发送所选资料及相关账号内容，服务商可能计费。不会自动发布。</p>
          <div className="md-form-foot">
            <button className="md-btn" type="button" onClick={() => setAsk(false)}>保持离线</button>
            <button className="md-btn is-primary" type="button" onClick={() => authorize(true)}>本次启用</button>
          </div>
        </div>
      </Dialog> : null}
      <FormDialog />
      {ready ? <SettingsDialog /> : null}
      {ready ? <ModelPicker /> : null}
      <Toast />
    </div>
  )
}

/**
 * 某一页渲染崩了不该把整个工作台变成白屏：
 * 接住错误，留住顶栏和导航，给一个回到首页的出口。
 */
class Boundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[dsh-media-desk] 界面渲染出错', error, info?.componentStack)
  }

  componentDidUpdate(prev) {
    // 换到别的页面时自动重来一次
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="md-page md-crashed" role="alert">
        <p className="md-crashed-title">{t('这一页出了点问题')}</p>
        <p className="md-muted">{t('你的内容都还在。可以回到灵感页，或者刷新页面再看。')}</p>
        <div className="md-crashed-actions">
          <button type="button" className="md-btn is-primary" onClick={() => { this.setState({ error: null }); this.props.onHome?.() }}>{t('回到灵感')}</button>
          <button type="button" className="md-btn" onClick={() => window.location.reload()}>{t('刷新页面')}</button>
        </div>
      </div>
    )
  }
}
