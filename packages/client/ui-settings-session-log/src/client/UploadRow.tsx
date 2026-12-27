/** General settings row and persistent shell notice for API log uploads. */
import { useCallback } from 'react'
import { Switch, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { UploadMutation, UploadSettings } from './upload-preference.ts'
import css from './UploadRow.module.css'

/** Accepted settings and mutation callbacks supplied by the plugin. */
export interface UploadInjected {
  hooks: {
    upload: ObservableSnapshot<ConfigFormSnapshot<UploadSettings>>
    mutation: ObservableSnapshot<UploadMutation>
  }
  setEnabled(enabled: boolean): Promise<void>
  dismiss(): void
}

type Face = InjectFace<UploadInjected> & PropsLocale<'settings.sessionLog'>

/**
 * Render the accepted API upload state.
 * @param props - settings hooks, writer and localized copy.
 * @returns the bottom preference row.
 */
export function UploadRow({ useUpload, useMutation, setEnabled, t }: PropsRuntime<'settings.general.group.data.item'> & Face) {
  const studio = typeof window !== 'undefined' && 'mediaDeskPreview' in window && window.mediaDeskPreview === true
  const upload = useUpload(value => value)
  const busy = useMutation(value => value.busy)
  const onToggle = useCallback((enabled: boolean) => { void setEnabled(enabled) }, [setEnabled])
  const title = studio ? '随模型请求上传会话日志' : t('title')
  return <div className={css.row}>
    <div>
      <div className={css.title}>{title}</div>
      <div className={css.description}>{studio ?
        '仅对 DeepSeek 官方及明确允许的模型端点生效。可能包含对话、工具结果和设备信息。关闭后从下次请求起停止附加日志，重新开启可能补传关闭期间的记录。发送消息仍会向所选模型提供必要上下文。'
        : t('description')}</div>
      {studio && upload.status !== 'ready' && <div role="status">尚未读取到生效设置</div>}
      {studio && upload.status === 'ready' && !upload.writable && <div role="status">当前设置为只读</div>}
    </div>
    <Switch checked={upload.value?.enabled === true} label={title}
      disabled={busy || upload.status !== 'ready' || !upload.writable}
      onChange={onToggle} />
  </div>
}

/**
 * Keep the save outcome visible after settings closes.
 * @param props - mutation hook, dismissal and localized copy.
 * @returns the current toast, or nothing.
 */
export function UploadToast({ useMutation, dismiss, t }: PropsRuntime<'shell.overlay'> & Face) {
  const state = useMutation(value => value)
  if (state.notice === null) return null
  return <Toast key={state.sequence} text={t(state.notice)} onDone={dismiss}
    {...state.notice === 'saved' ? { tone: 'success' as const } : {}} />
}
