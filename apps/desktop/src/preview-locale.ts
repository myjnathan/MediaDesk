/** Shared native and preload copy for the isolated preview. */
import type { DesktopLocale, DesktopMessages } from './locale.ts'

/** Apply the local brand without mutating the upstream dictionary.
 * @param locale - Locale chosen by the shell.
 * @returns Messages for the Alca main and welcome windows.
 */
export function previewLocale(locale: DesktopLocale): DesktopLocale {
  const messages = { ...locale.messages }
  for (const key of Object.keys(messages) as (keyof DesktopMessages)[]) {
    messages[key] = messages[key].replaceAll('DeepSeek Harness', 'Alca').replaceAll('Harness', 'Alca')
  }
  messages.startupAddressInUse = messages.startupAddressInUse.replaceAll(/\bdsh(?: web)?\b/gi, 'Alca')
  return { ...locale, messages: { ...messages, welcomeBrand: 'Alca', welcomeTitle: 'Alca',
    welcomeTaglineBefore: '欢迎使用 ', welcomeTaglineBrand: 'Alca', welcomeTaglineAfter: '',
    welcomeDescription: '可先进入工作区，稍后连接模型。' } }
}
