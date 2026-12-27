/** Group bodies render their declared preferences without duplicating card chrome. */
import type { PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SettingsGeneralGroupItemSlot } from '@deepseek-ai/dsh-client-ui-settings/client'

type GroupProps<K extends 'settings.general.item' | SettingsGeneralGroupItemSlot> = PropsRuntime<'settings.general.group'> & PropsRenderSlots<K>

/** @param props - authorized legacy item renderer. @returns the default preferences. */
export function GeneralGroup({ renderSlot }: GroupProps<'settings.general.item'>) {
  if (typeof window !== 'undefined' && 'mediaDeskPreview' in window && window.mediaDeskPreview === true) {
    return <>
      {renderSlot('settings.general.item', {}, { only: 'language' })}
      {renderSlot('settings.general.item', {}, { only: 'appearance' })}
      {renderSlot('settings.general.item', {}, { only: 'font-size' })}
    </>
  }
  return renderSlot('settings.general.item', {})
}

/** @param props - authorized display renderer. @returns the session display preferences. */
export function DisplayGroup({ renderSlot }: GroupProps<'settings.general.group.display.item'>) {
  return renderSlot('settings.general.group.display.item', {})
}

/** @param props - authorized interaction renderer. @returns the interaction preferences. */
export function InteractionGroup({ renderSlot }: GroupProps<'settings.general.group.interaction.item'>) {
  return renderSlot('settings.general.group.interaction.item', {})
}

/** @param props - authorized notifications renderer. @returns the available notification preferences. */
export function NotificationsGroup({ renderSlot }: GroupProps<'settings.general.group.notifications.item'>) {
  return renderSlot('settings.general.group.notifications.item', {})
}

/** @param props - authorized data renderer. @returns the data preferences. */
export function DataGroup({ renderSlot }: GroupProps<'settings.general.group.data.item'>) {
  if (typeof window !== 'undefined' && 'mediaDeskPreview' in window && window.mediaDeskPreview === true) {
    return renderSlot('settings.general.group.data.item', {}, {
      only: 'session-log-deepseek',
      fallback: <p role="status">当前服务未提供会话日志开关，无法确认日志上传状态。发送消息仍会向所选模型提供必要上下文。</p>,
    })
  }
  return renderSlot('settings.general.group.data.item', {})
}

/** @param props - authorized updates renderer. @returns release and update preferences. */
export function UpdatesGroup({ renderSlot }: GroupProps<'settings.general.group.updates.item'>) {
  return renderSlot('settings.general.group.updates.item', {})
}
