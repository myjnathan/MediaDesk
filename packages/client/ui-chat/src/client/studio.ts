/** @returns Whether the trusted desktop preload selected the studio's conversation presentation. */
export function inStudio(): boolean {
  return typeof window !== 'undefined' && 'mediaDeskPreview' in window && window.mediaDeskPreview === true
}
