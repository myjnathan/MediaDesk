/**
 * Platform-specific handoff formatting for explicit topic tags without mutating stored drafts.
 */

const TOPIC_PLATFORMS = new Set(['red', 'douyin'])

function formatTags(platform: string, tags: string): string {
  if (!TOPIC_PLATFORMS.has(platform) || tags.length > 2048 || /[^\p{L}\p{Nd}_#、，,;； \t]/u.test(tags)) return tags
  const list = tags.trim().split(/[、，,;；]/u).map(tag => tag.trim())
  const explicit = tags.includes('#')
  if (explicit && list.length === 1) return tags
  const word = explicit ? /^#[\p{L}\p{Nd}_]+$/u : /^[\p{Nd}_]*\p{L}[\p{L}\p{Nd}_]*$/u
  if (!list.every(tag => word.test(tag))) return tags
  return list.map(tag => explicit ? tag : '#' + tag).join(' ')
}

/**
 * Builds handoff copy with explicit hashtags for unambiguous bare tag lists on Red and Douyin.
 *
 * @param platform - Target platform ID ('red' or 'douyin' format bare tags; others pass through).
 * @param body - Draft body text kept verbatim without altering prose or author spacing.
 * @param tags - Draft tags text formatted only for a single bare tag or unambiguous delimited list.
 * @returns Combined handoff text joining non-empty body and resolved tags with a double newline.
 */
export function handoffText(platform: string, body: string, tags: string): string {
  const resolvedTags = formatTags(platform, tags)
  return [body, resolvedTags].filter(Boolean).join('\n\n')
}
