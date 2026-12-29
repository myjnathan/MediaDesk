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
  for (const plugin of list.plugins ?? []) {
    const status = plugin.enabled ? '已启用' : '已停用'
    items.push({ id:'bundle:'+plugin.name, page:'plugins', name:plugin.name, origin:plugin.source,
      summary:[plugin.version,plugin.source,'当前项目'].filter(Boolean).join(' · '),
      enabled:plugin.enabled, status:plugin.unavailable ? '无法加载' : status })
  }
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
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [failure,setFailure]=useState('')
  async function change(action:'install'|'remove'|'disable'|'enable'|'cancel', id?:string) {
    setBusy(true)
    setNotice('')
    setFailure('')
    try {
      const result=await extensionRequest(id ? { op:'plugin',action,id } : { op:'plugin',action })
      if (typeof result.pending === 'string') {
        const pending=result.pending
        present(previous => previous && { ...previous,pending,pluginError:'' })
      }
      setNotice(result.text ?? '')
    } catch (error) { setFailure(reason(error)) }
    finally { setBusy(false) }
  }
  useEffect(()=>{
    let current=true
    async function load() {
      try {
        const result=await extensionRequest({ op:'list' })
        const { skills,suites,connectors }=result
        if (!skills || !suites || !connectors) throw Error('扩展目录不完整。')
        if (current) {present({ ...result,skills,suites,connectors });warn('')}
      } catch (error) { if (current) warn(reason(error)) }
    }
    void load()
    return ()=>{ current=false }
  },[tick])
  const items=entries(list,!state.documentsDisabled)
  return { items,list,busy,change,notice,failure,message:warning || (!list?'正在读取工作室目录…':''),
    retry:warning ? ()=>{warn('');refresh(tick+1)}:undefined }
}

type Tools = ReturnType<typeof useStudioTools>

/** @param props - Shared project inventory and the selected bundle, if any.
 * @returns Native confirmation actions and outstanding changes for this project. */
export function PluginActions({ catalog,item }:{ catalog:Tools;item?:CatalogItem }) {
  const { list,busy,change,notice,failure }=catalog
  if (!list?.plugins) return null
  const plugin=list.plugins.find(row=>'bundle:'+row.name===item?.id)
  const error=failure || list.pluginError
  return <>
    {!plugin && <p>本地插件仅安装到当前项目。请选择不需要下载依赖的 DSH 插件文件夹。</p>}
    {plugin?.unavailable && <p role="alert">插件缺少文件或与当前版本不兼容。请卸载后重新安装。</p>}
    <div className={css.actions} aria-busy={busy}>
      {!plugin && <button type="button" className={css.primary} disabled={busy || !!list.pending}
        onClick={()=>{void change('install')}}>安装本地插件</button>}
      {plugin && <>
        {!plugin.unavailable && <button type="button" disabled={busy || !!list.pending}
          onClick={()=>{void change(plugin.enabled ? 'disable':'enable',plugin.name)}}>{plugin.enabled?'停用插件':'启用插件'}</button>}
        <button type="button" disabled={busy || !!list.pending} onClick={()=>{void change('remove',plugin.name)}}>卸载插件</button>
      </>}
      {list.pending && <button type="button" disabled={busy} onClick={()=>{void change('cancel')}}>撤销变更</button>}
    </div>
    {busy && <p role="status">正在核对插件…</p>}
    {error && <p role="alert">{error}</p>}
    {(list.pending || notice) && <p role="status">{list.pending || notice}</p>}
  </>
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
  if (item.id.startsWith('bundle:')) return <PluginActions catalog={catalog} item={item}/>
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
