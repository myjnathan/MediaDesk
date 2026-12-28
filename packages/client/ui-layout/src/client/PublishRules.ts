/** Publication and local platform preview share the same destination limits. */
import type { Channel } from './studio-store.ts'
import { socialLabels as t } from './SocialLabels.ts'

/** Per-platform requirements and the official site shown before handoff. */
export const destinations = {
  小红书: { id: 'red', format: 'album', host: 'creator.xiaohongshu.com', name: '小红书' },
  'X 英文': { id: 'x', format: 'tweet', host: 'x.com', name: 'X' },
  抖音: { id: 'douyin', format: 'album', host: 'creator.douyin.com', name: '抖音' },
  哔哩哔哩: { id: 'bilibili', format: 'video', host: 'member.bilibili.com', name: '哔哩哔哩' },
  快手: { id: 'kuaishou', format: 'video', host: 'cp.kuaishou.com', name: '快手' },
  视频号: { id: 'channels', format: 'video', host: 'channels.weixin.qq.com', name: '视频号' },
  公众号: { id: 'wechat', format: 'text', host: 'mp.weixin.qq.com', name: '公众号' },
  TikTok: { id: 'tiktok', format: 'video', host: 'www.tiktok.com', name: 'TikTok' },
  Instagram: { id: 'instagram', format: 'album', host: 'www.instagram.com', name: 'Instagram' },
  YouTube: { id: 'youtube', format: 'video', host: 'studio.youtube.com', name: 'YouTube' },
} as const
/** One registered publication target. */
export type ChannelInfo = typeof destinations[Channel]

/**
 * @param channel - Author-selected target.
 * @param chosen - Ordered references selected for this edition.
 * @param length - Combined body and tag length in Unicode code points.
 * @returns A visible refusal or an empty string when format checks pass.
 */
export function publicationRefusal(channel: Channel, chosen: string[], length: number): string {
  const target = destinations[channel]
  if (chosen.some(file => !/\.(png|mp4)$/.test(file))) return '示例图和参考文档不能交接。请在发布准备中选择 PNG 图片或 MP4 视频。'
  const video = chosen.filter(file => file.endsWith('.mp4')).length
  if (target.id === 'x' && length > 280) return '正文和话题超过 280 个字符，请精简。'
  if (target.id === 'x' && chosen.length > 4) return '本次最多选 4 张图片。'
  if (target.format === 'album' && !chosen.length) return t.mediaRequired
  if (target.format === 'video' && video !== 1) return t.videoOnly
  if (target.format === 'text' && video) return t.picturesOnly
  if (chosen.length > 12) return t.tooMany
  if (video && chosen.length > 1) return '图片和视频请分开交接，每次只选一条视频。'
  return ''
}
