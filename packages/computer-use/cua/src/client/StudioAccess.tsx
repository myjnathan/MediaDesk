/** Read the same profile and native access state as the full permission page. */
import css from './StudioAccess.module.css'
import { useCallback, useEffect, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { PermissionPanel, type PermissionPanelProps } from './PermissionPanel.tsx'

/**
 * @param props - Existing configuration and access lifecycle, including the profile switch.
 * @returns Read-only permission summary. System grants remain explicit.
 */
export function StudioAccess(props: PermissionPanelProps & { editor: string; setEnabled: (enabled: boolean) => Promise<boolean> }) {
  const [view, show] = useState(false)
  const form = props.useCuaInputPreference(state => state)
  const enabled = form.value?.enabled
  const changing = props.useCuaPermissions(state => state.changing)
  const [failed, setFailed] = useState(false)
  const system = props.useCuaPermissions(state => state.system)
  const apps = props.useCuaPermissions(state => state.applications)
  const { refresh, editor, setEnabled } = props
  const close = useCallback(() => { show(false) }, [])
  const toggle = useCallback(() => {
    if (enabled === undefined || changing) return
    void setEnabled(!enabled).then((success) => { setFailed(!success) }, () => { setFailed(true) })
  }, [changing, enabled, setEnabled])
  const known = enabled && !apps.busy && !apps.error ? apps.value : undefined
  const matches = (grant: { name: string }) => grant.name === editor
  const saved = known?.blockedApps.some(matches) ? '有同名应用被拒绝，请在权限中核对。'
    : known?.allowedApps.some(matches) ? '曾允许同名应用。执行时仍会核对应用身份。'
      : known ? '尚未发现同名授权。首次操作需确认应用。' : '应用授权需在执行前核对。'
  useEffect(() => {
    if (!enabled) return
    refresh()
    window.addEventListener('focus', refresh)
    return () => { window.removeEventListener('focus', refresh) }
  }, [enabled, refresh])
  const info = system.value
  const status = enabled === undefined ? '配置未就绪'
    : !enabled ? '电脑操作未启用'
      : system.busy ? '正在检查系统权限'
        : system.error || !info ? '暂时无法读取权限'
          : info.platform === 'darwin'
            ? [info.accessibility ? '辅助功能已允许' : '需允许辅助功能',
              info.screenRecording ? '录屏已允许' : '需允许录屏'].join(' · ')
            : info.sessionLocked !== false || !info.captureAvailable ? '请检查桌面访问权限' : '可读取桌面'
  return <>
    <div><span role="status">{status}</span>{enabled && <small className={css.access}>{saved}</small>}</div>
    <button type="button" onClick={() => { show(true) }}>管理权限</button>
    <Modal className={css.dialog ?? ''} contentClassName={css.scroll ?? ''} open={view} title="电脑操作权限" closeLabel="关闭权限" onClose={close}
      footer={<Button variant="primary" onClick={close}>返回剪辑任务</Button>}>
      <div className={css.toggle}>允许 Muse 使用电脑操作
        <Button variant="outline" disabled={!form.writable || changing || enabled === undefined}
          onClick={toggle}>
          {changing ? '正在保存' : enabled ? '停用电脑操作' : '启用电脑操作'}
        </Button>
      </div>
      {failed && <p role="alert">未能保存设置，请重试。</p>}
      {view && enabled && <PermissionPanel {...props} />}
    </Modal>
  </>
}
