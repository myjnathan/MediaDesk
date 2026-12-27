/** Shared native and preload copy for the isolated preview. */
import type { DesktopLocale, DesktopMessages } from './locale.ts'

/** Apply the local brand without mutating the upstream dictionary.
 * @param locale - Locale chosen by the shell.
 * @returns Messages for the MediaDesk main and welcome windows.
 */
export function previewLocale(locale: DesktopLocale): DesktopLocale {
  const messages = { ...locale.messages }
  for (const key of Object.keys(messages) as (keyof DesktopMessages)[]) {
    messages[key] = messages[key].replaceAll('DeepSeek Harness', 'MediaDesk').replaceAll('Harness', 'MediaDesk')
  }
  messages.startupAddressInUse = messages.startupAddressInUse.replaceAll(/\bdsh(?: web)?\b/gi, 'MediaDesk')
  return { ...locale, messages: { ...messages, welcomeBrand: 'MediaDesk', welcomeTitle: 'MediaDesk Preview',
    welcomeTaglineBefore: '欢迎使用 ', welcomeTaglineBrand: 'MediaDesk', welcomeTaglineAfter: '',
    welcomeDescription: '可先进入工作区，稍后连接模型。' } }
}
