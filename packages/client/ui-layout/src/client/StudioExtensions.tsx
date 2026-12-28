/** Keep independent studio services separate from optional document actions. */
import { useCallback, useEffect, useState } from 'react'
import { usePreferences } from './creator-tools.ts'
import { extensionRequest, reason, type Listing } from './extension-bridge.ts'
import type { CatalogItem, Section } from './extension-catalog.ts'
import { StudioConnector } from './StudioConnector.tsx'
import { FactCheck, WordDocument } from './StudioDocuments.tsx'
import css from './ExtensionCenter.module.css'

function entries(list:Listing|undefined,enabled:boolean) {
  const origin = 'Alca'
  const items:CatalogItem[]=[{ id:'plugin-documents',page:'plugins',origin,name:'文档工具',
    summary:'Word 导出与套件内的数字复核。停用不会影响项目搜索或已导出的文件。',enabled,status:enabled?'已启用':'未启用' }]
  if (!list) return items
  for (const source of list.connectors) {
    items.push({ id:'source-'+source.id,page:'connectors',name:source.name,summary:source.description,origin,
      enabled:source.id==='local'||source.id==='github',status:source.status })
  }
  if (!enabled) return items
  for (const row of list.suites) items.push({ id:'suite-'+row.id,page:'suites',name:row.name,summary:row.description,origin,enabled,status:'本机可运行' })
  for (const row of list.skills) items.push({ id:'skill-'+row.id,page:'skills',name:row.name,summary:row.description,origin,enabled,status:'本机可运行' })
  return items
}

/** @returns The studio-owned catalog and recovery state. */
export function useStudioTools() {
  const { state }=usePreferences()
  const [list,present]=useState<Listing>()
  const [tick,refresh]=useState(0)
  const [warning,warn]=useState('')
  useEffect(()=>{
    let current=true
    async function load() {
      try {
        const { skills,suites,connectors }=await extensionRequest({ op:'list' })
        if (!skills || !suites || !connectors) throw Error('扩展目录不完整。')
        if (current) {present({ skills,suites,connectors });warn('')}
      } catch (error) { if (current) warn(reason(error)) }
    }
    void load()
    return ()=>{ current=false }
  },[tick])
  const items=entries(list,!state.documentsDisabled)
  return { items,list,message:warning || (!list?'正在读取工作室目录…':''),
    retry:warning ? ()=>{warn('');refresh(tick+1)}:undefined }
}

type Detail = {
  onOpenArtifact?: ((file:string)=>void) | undefined
  item:CatalogItem
  catalog:ReturnType<typeof useStudioTools>
  inspect:(id:string)=>void
  navigate:(page:Section)=>void
}

/** @param props - The selected item and its parent catalog. @returns An action within the studio. */
export function StudioToolDetail({ item,catalog,inspect,navigate,onOpenArtifact }:Detail) {
  const { state,save }=usePreferences()
  const [warning,warn]=useState('')
  const connectors = useCallback(() => { navigate('connectors') }, [navigate])
  if (item.page==='plugins') return <>
    <div className={css.actions}>
      <button type="button" onClick={()=>{
        try {save({ ...state,documentsDisabled:item.enabled }); warn('')}
        catch(error) {warn(reason(error))}
      }}>{item.enabled?'停用插件':'启用插件'}</button>
      {item.enabled && <button className={css.primary} type="button" onClick={()=>{inspect('suite-documents')}}>文档与数据</button>}
    </div>
    {warning && <p role="alert">{warning}</p>}
  </>
  if (item.page==='connectors') return <StudioConnector item={item} back={connectors}/>
  if (item.id==='skill-docx') return <WordDocument onOpenArtifact={onOpenArtifact}/>
  if (item.id==='skill-facts') return <FactCheck/>
  const suite=catalog.list?.suites.find(row=>'suite-'+row.id===item.id)
  return <>
    <h3>选择要做的事</h3>
    {suite?.skillIds.map((id)=>{
      const tool=catalog.items.find(row=>row.id==='skill-'+id)
      if (!tool) return <p key={id} role="alert">缺少技能 · {id}</p>
      return <div className={css.step} key={id}>
        <button type="button" className={css.primary} onClick={()=>{inspect(tool.id)}}>{tool.name}</button>
        <small>{tool.summary}</small>
      </div>
    })}
  </>
}
