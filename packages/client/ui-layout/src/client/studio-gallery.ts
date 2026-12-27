/** Static designs exported from the original MediaDesk landscape artwork. */
import quiet from './assets/landscape-en-0.jpg'
import depth from './assets/landscape-en-1.jpg'
import drift from './assets/landscape-en-2.jpg'
import more from './assets/landscape-en-3.jpg'
import type { Work } from './studio-store.ts'
import cover from './assets/landscape-0.jpg'
import subject from './assets/landscape-1.jpg'
import mist from './assets/landscape-2.jpg'
import boat from './assets/landscape-3.jpg'
import edges from './assets/landscape-4.jpg'

/** Ordered pages of the bundled Chinese photography example. */
export const sample = [
  [cover, '山水之间，留白的艺术'],
  [subject, '先找主角，再做减法'],
  [mist, '让雾气分开远近'],
  [boat, '给小舟留一个去处'],
  [edges, '收起镜头，再看一眼'],
] as const

const english = [
  [quiet, 'The art of quiet space'],
  [depth, 'Find depth in the mist'],
  [drift, 'Leave room to drift'],
  [more, 'Look once more'],
] as const

/**
 * Choose the original bundled pages for this work's platform.
 * @param work - Starter topic.
 * @returns Its designed pages, never submitted as user attachments.
 */
export function galleryFor(work: Work): typeof english | typeof sample {
  return work.channel === 'X 英文' ? english : sample
}

/**
 * Resolve a bundled picture through the fixed page catalog.
 * @param file - Shelf reference.
 * @returns Only a known bundled page, never a persisted path or URL.
 */
export function starterImage(file: string): string | undefined {
  const match = /^Sample-(zh|en)-([0-4])\.jpg$/.exec(file)
  return match ? (match[1] === 'en' ? english : sample)[Number(match[2])]?.[0] : undefined
}
