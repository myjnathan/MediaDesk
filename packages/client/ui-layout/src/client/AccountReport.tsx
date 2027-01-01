import { useState } from 'react'
import { accountLabel,latest,type Work } from './studio-store.ts'
import { action,evidenceFor,metricText,questions,type Ledger,type Aim } from './account-report.ts'
import ui from './Production.module.css'

function Notes(){
  const [raw,write]=useState('')
  const lines=questions(raw)
  return <div className={ui.stack}>
    <textarea aria-label="已授权的匿名评论" placeholder="粘贴已获授权的匿名评论，每行一条" maxLength={2400}
      value={raw} onChange={(e)=>{ write(e.target.value) }}/>
    {raw.length>=2400&&<small role="status">评论已到 2400 字符上限，请分批整理。</small>}
    {raw&&<>
      <small>提取到 {lines.length} 个不同问句，未计入反馈指标。关闭看板即清空。</small>
      {lines.map(line=><span key={line}>下次可回应 · {line}</span>)}
      <button type="button" onClick={()=>{ write('') }}>清空评论</button>
    </>}
  </div>
}

type Props={ book:Ledger|undefined; works:Work[]; open:(work:Work)=>void; current:string }
export function AccountReport({ book,works,open,current }:Props){
  const [expanded,show]=useState(false)
  const [aim,pick]=useState<Aim>('learn')
  if(!works.length)return null
  return <details className={ui.panel} onToggle={(e)=>{ show(e.currentTarget.open) }}>
    <summary>账号复盘 · {works.length} 份账号稿</summary>
    {expanded&&<div className={ui.stack}>
      <small>仅比较各账号最新保存版本。样本独立显示，未向官网查询。</small>
      <select aria-label="复盘指标" value={aim} onChange={(e)=>{
        const value=e.target.value
        pick(value==='reference'||value==='discussion'?value:'learn')
      }}>
        <option value="learn">练习完成</option><option value="discussion">讨论回应</option><option value="reference">查阅使用</option>
      </select>
      {!book&&<span role="alert">本地记录不可读，请重新打开。</span>}
      {works.map((w)=>{
        if(!w.edition)return null
        const v=latest(w)
        const data=book&&evidenceFor(book,w,aim)
        return <div key={JSON.stringify([w.id,w.edition.account,w.channel,v.version,aim,data?.batch.id])}
          className={[ui.box,ui.stack].join(' ')}>
          <strong>{w.channel} · {accountLabel(w.edition.account,w.edition.name)}</strong>
          <small>{v.title} · v{v.version}</small>
          {data?<>
            <small>{data.batch.date} · {data.batch.source} · 原帖 {data.sample.post}</small>
            {data.percent===undefined?'暂无有效样本':<>
              <strong>{metricText(data.percent)} · {data.sample.successes} / {data.sample.attempts}</strong>
              <span>{action(aim,data.sample.successes===data.sample.attempts)}</span>
            </>}
          </>:book&&'此版本暂无该指标'}
          {current===w.id?<Notes/>:<button type="button" onClick={()=>{ open(w) }}>打开这份账号稿</button>}
        </div>
      })}
    </div>}
  </details>
}
