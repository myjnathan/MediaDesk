/** Only local manifest state. Account discovery may prepare a CLI and must stay separate. */
import { useState } from 'react'
import type { BundleInfo } from '@deepseek-ai/dsh-api-remotes/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import css from './StudioExtensions.module.css'

const components = [
  ['feishu', '飞书'], ['wecom', '企业微信'], ['dingtalk', '钉钉'], ['tencent-meeting', '腾讯会议'],
  ['notion', 'Notion'], ['tencent-docs', '腾讯文档'], ['linear', 'Linear'],
] as const
const names = components.map(([id]) => '@deepseek-ai/dsh-' + id)
type Component = Pick<BundleInfo, 'name' | 'availability' | 'installed' | 'enabled'> & { failed: boolean }
type Props = Pick<PropsRuntime<'shell.extensions'>, 'page'> & {
  inventory: (names: string[]) => Promise<readonly Component[] | undefined>
}

function status(row?: Component) {
  if (!row) return '目录未列出'
  if (row.failed) return '组件异常'
  if (row.availability === 'missing') return row.installed || row.enabled ? '组件异常' : '组件未安装'
  return row.enabled ? '组件已启用' : '已安装，未启用'
}

/** @param props - Local catalog reader. @returns Component state without inspecting any account. */
export function StudioExtensions({ page, inventory }: Props) {
  const [rows, display] = useState<readonly Component[] | 'loading' | 'failed'>()
  if (page !== 'connectors') return null
  const inspect = async () => {
    display('loading')
    try { display(await inventory(names) ?? 'failed') }
    catch { display('failed') }
  }
  const visible = rows && typeof rows !== 'string'
  return <section aria-label="本机连接器组件" className={css.inventory}>
    <div>
      <button type="button" disabled={rows === 'loading'} onClick={() => { void inspect() }}>
        {rows === 'loading' ? '检查中…' : rows === 'failed' ? '重试检查' : visible ? '刷新组件状态' : '检查本机组件'}
      </button>
      {visible && <button type="button" onClick={() => { display(undefined) }}>收起组件状态</button>}
      <small>仅读取本机组件清单，未检查账号。不会安装或启用服务。</small>
    </div>
    {rows === 'failed' && <p role="alert">无法读取本机清单，组件状态未知。</p>}
    {visible && <ul>{components.map(([id, label], index) => <li key={id}>
      {label}<small>{status(rows.find(row => row.name === names[index]))}</small>
    </li>)}</ul>}
  </section>
}
