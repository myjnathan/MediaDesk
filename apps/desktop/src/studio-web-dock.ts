/** A creator site has its own sandbox. Only the trusted renderer supplies the visible right pane. */
import { WebContentsView, type BrowserWindow, type WebPreferences, type Rectangle } from 'electron'

export type DockRect = Rectangle & { id: string }

export function dockRect(value: unknown): DockRect | undefined {
  if (!value || typeof value !== 'object') return
  const { id, x, y, width, height } = value as DockRect
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) return
  if (![x, y, width, height].every(n => Number.isSafeInteger(n) && n >= 0 && n < 32768)) return
  if (width < 240 || height < 160) return
  return { id, x, y, width, height }
}

export class CreatorView {
  private readonly view: WebContentsView
  private readonly owner: BrowserWindow
  readonly webContents: Electron.WebContents

  constructor(owner: BrowserWindow, webPreferences: WebPreferences) {
    this.owner = owner
    this.view = new WebContentsView({ webPreferences })
    this.view.setVisible(false)
    this.view.setBorderRadius(10)
    this.webContents = this.view.webContents
    owner.contentView.addChildView(this.view)
    this.webContents.once('destroyed', () => {
      if (!owner.isDestroyed()) owner.contentView.removeChildView(this.view)
    })
    this.webContents.once('render-process-gone', () => { this.destroy() })
  }

  isDestroyed() { return this.webContents.isDestroyed() }
  isVisible() { return !this.isDestroyed() && this.view.getVisible() && this.owner.isVisible() }
  hide() { if (!this.isDestroyed()) this.view.setVisible(false) }
  destroy() { if (!this.isDestroyed()) this.webContents.close() }
  loadURL(url: string) { return this.webContents.loadURL(url) }

  show(rect: DockRect, zoom: number) {
    if (this.isDestroyed() || this.owner.isDestroyed()) return
    const frame = this.owner.getContentBounds()
    const x = Math.round(rect.x * zoom)
    const y = Math.round(rect.y * zoom)
    const width = Math.min(frame.width - x, Math.round(rect.width * zoom))
    const height = Math.min(frame.height - y, Math.round(rect.height * zoom))
    // Keep native controls, the left rail and the host's return action outside the guest.
    if (x < 40 || y < 64 || width < 190 || height < 120) { this.hide(); return }
    this.view.setBounds({ x, y, width, height })
    this.webContents.setZoomFactor(Math.max(0.5, Math.min(1, width / 1000)))
    this.view.setVisible(true)
  }
}
