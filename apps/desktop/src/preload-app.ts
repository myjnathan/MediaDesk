import type { FileSaveResult } from '@deepseek-ai/dsh-client-ui-file-actions/types'
/** Origin-scoped boot, native directory selection, host paths of picked files, and update presentation with native confirmation actions. */

import type { DesktopChannelState, DesktopChannelChangeResult } from '@deepseek-ai/dsh-client-ui-settings-general/types'
import type { DesktopShortcutInput, ShortcutConfigSnapshot, ShortcutSaveResult } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { DESKTOP_IPC, SCHEME, type DshDesktopProductApi, type DesktopUpdatePresentation } from './ipc.ts'
import { PLATFORM_IPC } from './platform-ipc.ts'
import { markDocumentPlatform, syncWindowFullscreen } from './preload-platform.ts'
import { syncNativeTheme } from './preload-theme.ts'
import { installWorkspaceCaption } from './preload-caption.ts'
import { installMandatoryUpdateOverlay } from './preload-mandatory-overlay.ts'
import { createDesktopBrowserBridge } from './preload-browser.ts'
import type { FileDragHandle } from '@deepseek-ai/dsh-util-file-drag'
import { createSharedTextureClientExport } from './shared-texture/preload.ts'

function createProductApi(): DshDesktopProductApi {
  return {
    protocolVersion: 1,
    fileActions: {
      save: request => ipcRenderer.invoke(DESKTOP_IPC.fileSave, request) as Promise<FileSaveResult>,
      readClipboardImage: url => ipcRenderer.invoke(DESKTOP_IPC.clipboardImageRead, url) as
        Promise<{ bytes: Uint8Array; mediaType: string }>,
    },
    browser: createDesktopBrowserBridge(),
    fileDrag: {
      prepare: (source, requestId) => ipcRenderer.invoke(DESKTOP_IPC.fileDragPrepare, source, requestId) as
        Promise<FileDragHandle | undefined>,
      cancel: (requestId) => { void ipcRenderer.invoke(DESKTOP_IPC.fileDragCancel, requestId).catch((_error: unknown) => {
        // Main-process shutdown cancels any remaining preparations.
      }) },
      start: handle => ipcRenderer.invoke(DESKTOP_IPC.fileDragStart, handle) as Promise<boolean>,
      release: (handle) => { void ipcRenderer.invoke(DESKTOP_IPC.fileDragRelease, handle).catch((_error: unknown) => {
        // Main-process shutdown also releases every prepared file.
      }) },
    },
    deviceInfo: () => ipcRenderer.invoke(DESKTOP_IPC.deviceInfo) as Promise<string>,
    keyboard: {
      closeWindow: revision => ipcRenderer.invoke(DESKTOP_IPC.shortcutsCloseWindow, revision) as Promise<void>,
      subscribe: (listener) => {
        const handle = (_event: Electron.IpcRendererEvent, input: DesktopShortcutInput): void => {
          if (input.kind === 'iframe') {
            const element = document.activeElement
            if (!(element instanceof HTMLIFrameElement) || !element.isConnected
              || !element.matches('iframe[data-sidebar-browser-frame], iframe[data-html-preview]')) return
            if (input.frameName === '' || element.name !== input.frameName) return
          }
          if (input.kind === 'webview') {
            const element = document.activeElement
            if (element?.matches('webview[data-sidebar-browser-frame]') !== true || !element.isConnected
              || input.frameName === '' || element.getAttribute('name') !== input.frameName) return
          }
          listener(input)
        }
        ipcRenderer.on(DESKTOP_IPC.shortcutsInput, handle)
        return () => { ipcRenderer.off(DESKTOP_IPC.shortcutsInput, handle) }
      },
    },
    shortcuts: {
      get: definitions => ipcRenderer.invoke(DESKTOP_IPC.shortcutsGet, definitions) as Promise<ShortcutConfigSnapshot>,
      edit: (edit, revision) => ipcRenderer.invoke(DESKTOP_IPC.shortcutsEdit, edit, revision) as Promise<ShortcutSaveResult>,
      recording: active => ipcRenderer.invoke(DESKTOP_IPC.shortcutsRecording, active) as Promise<void>,
      subscribe(listener) {
        const handle = (_event: Electron.IpcRendererEvent, snapshot: ShortcutConfigSnapshot): void => { listener(snapshot) }
        ipcRenderer.on(DESKTOP_IPC.shortcutsChanged, handle)
        return () => { ipcRenderer.off(DESKTOP_IPC.shortcutsChanged, handle) }
      },
    },
    textures: createSharedTextureClientExport(ipcRenderer),
    updates: {
      channels: {
        get: () => ipcRenderer.invoke(DESKTOP_IPC.updatesChannelGet) as Promise<DesktopChannelState>,
        set: channel => ipcRenderer.invoke(DESKTOP_IPC.updatesChannelSet, channel) as Promise<DesktopChannelChangeResult>,
        unlockNightly: () => ipcRenderer.invoke(DESKTOP_IPC.updatesChannelUnlock) as Promise<DesktopChannelChangeResult>,
        subscribe(listener) {
          const handle = (_event: Electron.IpcRendererEvent, state: DesktopChannelState): void => { listener(state) }
          ipcRenderer.on(DESKTOP_IPC.updatesChannelChanged, handle)
          return () => { ipcRenderer.off(DESKTOP_IPC.updatesChannelChanged, handle) }
        },
      },
      status: () => ipcRenderer.invoke(DESKTOP_IPC.updatesStatus) as Promise<DesktopUpdatePresentation>,
      open: () => ipcRenderer.invoke(DESKTOP_IPC.updatesOpen) as Promise<void>,
      subscribe(listener) {
        const handle = (_event: Electron.IpcRendererEvent, state: DesktopUpdatePresentation): void => { listener(state) }
        ipcRenderer.on(DESKTOP_IPC.updatesPresentation, handle)
        return () => { ipcRenderer.off(DESKTOP_IPC.updatesPresentation, handle) }
      },
    },
  }
}

if (location.protocol === `${SCHEME}:` && location.hostname === 'app') {
  // Chromium commits about:blank without Electron's cancellable navigation events.
  navigation.addEventListener('navigate', (event) => {
    if (new URL(event.destination.url).protocol === 'about:') event.preventDefault()
  })
  if (process.isMainFrame && process.argv.includes('--mediadesk-preview')) {
    contextBridge.exposeInMainWorld('mediaDeskPreview', true)
    const listen = (topic: string, listener: (value: unknown) => void) => {
      const receive = (_event: Electron.IpcRendererEvent, value: unknown): void => { listener(value) }
      ipcRenderer.on(topic, receive)
      return () => { ipcRenderer.off(topic, receive) }
    }
    contextBridge.exposeInMainWorld('mediaDeskStudio', {
      subscribe: (handler: (request: unknown) => void) => listen(DESKTOP_IPC.studioRequest, handler),
      onCancel: (handler: (id: string) => void) => listen(DESKTOP_IPC.studioCancel, (value: unknown) => {
        if (typeof value === 'string') handler(value)
      }),
      reply: (id: string, result: unknown) => {
        return ipcRenderer.invoke(DESKTOP_IPC.studioReply, id, result).catch(() => undefined)
      },
    })
    contextBridge.exposeInMainWorld('mediaDeskEditor', (payload: unknown) => ipcRenderer.invoke(DESKTOP_IPC.studioEditor, payload))
    contextBridge.exposeInMainWorld('mediaDeskPlatforms', (payload: unknown) => ipcRenderer.invoke(DESKTOP_IPC.studioPlatforms, payload))
    contextBridge.exposeInMainWorld('mediaDeskDouyin', (op: unknown) => ipcRenderer.invoke(DESKTOP_IPC.studioDouyin, op))
    listen(DESKTOP_IPC.studioProjectsChanged, () => { window.dispatchEvent(new Event('mediadesk:projects-changed')) })
    contextBridge.exposeInMainWorld('mediaDeskProjects', (payload: unknown) => ipcRenderer.invoke(DESKTOP_IPC.studioProjects, payload))
    contextBridge.exposeInMainWorld('mediaDeskExtensions', (payload: unknown) => ipcRenderer.invoke(DESKTOP_IPC.studioExtensions, payload))
    const picked=(file:File)=>({ path:webUtils.getPathForFile(file),size:file.size,modified:file.lastModified })
    type EventFile = File | { ticket: string; scope: string }
    type Cue = { id: string; start: number; end: number }
    type Clip = { file: EventFile; start: number; end: number; picture?: { file: EventFile; start: number; duration: number } }
    type RadioSegment = { file: EventFile; start: number; end: number }
    type RadioTrack = RadioSegment & { gainDb?: number; fadeInSec?: number; fadeOutSec?: number; muted?: boolean; locked?: boolean }
    type RadioTrackFields = { gainDb?: number; fadeInSec?: number; fadeOutSec?: number; muted?: boolean; locked?: boolean }
    type RadioMusic = RadioTrack | ({ direction: 'A' | 'B' | 'C' } & RadioTrackFields)
    type RadioPreview = {
      direction: 'A' | 'B' | 'C'
      durationSec: number
      cutPointsSec?: number[]
      withVoice?: boolean
      voiceClip?: RadioSegment
    }
    type RadioMix = {
      clips: RadioSegment[]
      host?: RadioTrack
      ambience?: RadioTrack
      music?: RadioMusic
      interviewTrack?: RadioTrackFields
      processing: 'raw' | 'broadcast_ref'
      format: 'wav' | 'mp3'
      styleProfile?: { lowRatio: number; midRatio: number; highRatio: number; silenceRatio: number; lra: number | null }
    }
    const input = (file: EventFile) => 'ticket' in file ? { ticket: file.ticket, scope: file.scope } : picked(file)
    const requestIdOf = (requestId?: string) => requestId ? { requestId } : {}
    type ProAspect = '16:9' | '9:16'
    type ProClip = { file: EventFile; start: number; end: number; subtitle?: string }
    type ProBlenderSpec = {
      aspect: ProAspect
      transparentBg?: boolean
      engine?: 'cycles_metal' | 'eevee'
      cameraYawDeg?: number
      cameraDistance?: number
      subjectScale?: number
      accent?: string
      title?: string
      samples?: number
    }
    type ProLayer = {
      id: string
      tag?: string
      role?: string
      animations?: { property: string }[]
      blur?: { fullScreen?: boolean; dynamic?: boolean; prerendered?: boolean }
    }
    type ProHeadline = {
      text: string
      position?: 'center' | 'bottom' | 'top'
      startSec?: number
      endSec?: number
      fontSizePx?: number
      color?: string
    }
    type ProImage = { bytes: Uint8Array } | { file: EventFile }
    type MultiPlatform = '小红书' | '抖音' | '公众号' | '视频号' | '哔哩哔哩' | 'X 英文' | '广播'
    type MultiVariantRow = {
      rowId: string
      platform: MultiPlatform
      accountId: string
      aspect: ProAspect
      variables: { title: string; badge: string; hook: string; cta: string }
      burnOverlay?: boolean
    }
    type MultiRenderSpec = {
      masterHash: string
      sourceClip: { file: EventFile; start: number; end: number }
      rows: MultiVariantRow[]
    }
    type ProCodeVideo = {
      aspect: ProAspect
      layers: ProLayer[]
      plate: { file: EventFile }
      headline?: ProHeadline
      heroPng?: ProImage
      hero?: { widthPct?: number; xPct?: number; yPct?: number }
      foreground?: { file: EventFile; keyColor?: string; similarity?: number; blend?: number }
    }
    const blenderParams = (spec: ProBlenderSpec) => ({
      aspect: spec.aspect,
      ...(spec.transparentBg !== undefined ? { transparentBg: spec.transparentBg } : {}),
      ...(spec.engine !== undefined ? { engine: spec.engine } : {}),
      ...(spec.cameraYawDeg !== undefined ? { cameraYawDeg: spec.cameraYawDeg } : {}),
      ...(spec.cameraDistance !== undefined ? { cameraDistance: spec.cameraDistance } : {}),
      ...(spec.subjectScale !== undefined ? { subjectScale: spec.subjectScale } : {}),
      ...(spec.accent !== undefined ? { accent: spec.accent } : {}),
      ...(spec.title !== undefined ? { title: spec.title } : {}),
      ...(spec.samples !== undefined ? { samples: spec.samples } : {}),
    })
    const imageOf = (image: ProImage) => 'file' in image ? { file: input(image.file) } : image.bytes
    const cuesOf = (cues: Cue[]) => cues.map(c => ({ id: c.id, start: c.start, end: c.end }))
    const trackFieldsOf = (track: RadioTrackFields) => ({
      ...(track.gainDb !== undefined ? { gainDb: track.gainDb } : {}),
      ...(track.fadeInSec !== undefined ? { fadeInSec: track.fadeInSec } : {}),
      ...(track.fadeOutSec !== undefined ? { fadeOutSec: track.fadeOutSec } : {}),
      ...(track.muted !== undefined ? { muted: track.muted } : {}),
      ...(track.locked !== undefined ? { locked: track.locked } : {}),
    })
    const trackOf = (track: RadioTrack) => ({ file: input(track.file), start: track.start, end: track.end, ...trackFieldsOf(track) })
    const segmentOf = (segment: RadioSegment) => ({ file: input(segment.file), start: segment.start, end: segment.end })
    contextBridge.exposeInMainWorld('alcaEvent', {
      grant: (file: File, scope: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'grant', file: picked(file), scope }),
      resume: (ref: { ticket: string; scope: string }) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'resume', scope: ref.scope, ticket: ref.ticket }),
      inspect: (file: File, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'inspect', file: picked(file), ...requestIdOf(requestId) }),
      transcribe: (file: EventFile, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'transcribe', file: input(file), ...requestIdOf(requestId) }),
      scenes: (file: EventFile, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'scenes', file: input(file), ...requestIdOf(requestId) }),
      visual: (file: EventFile, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'visual', file: input(file), ...requestIdOf(requestId) }),
      frame: (file: EventFile, time: number) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'frame', file: input(file), time }),
      align: (file: EventFile, rttm: string, cues: Cue[], requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'align', file: input(file), rttm, cues: cuesOf(cues), ...requestIdOf(requestId) }),
      channels: (file: EventFile, cues: Cue[], requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'channels', file: input(file), cues: cuesOf(cues), ...requestIdOf(requestId) }),
      render: (clips: Clip[], format: string, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction, {
        op: 'render', format,
        clips: clips.map(c => ({
          file: input(c.file), start: c.start, end: c.end,
          ...(c.picture ? { picture: { file: input(c.picture.file), start: c.picture.start, duration: c.picture.duration } } : {}),
        })),
        ...requestIdOf(requestId),
      }),
      radioQc: (file: EventFile, expectFormat?: 'any' | 'wav' | 'mp3', requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction, {
        op: 'radio-qc', file: input(file), ...(expectFormat ? { expectFormat } : {}), ...requestIdOf(requestId),
      }),
      radioStyle: (file: EventFile, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'radio-style', file: input(file), ...requestIdOf(requestId) }),
      radioPreview: (spec: RadioPreview, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction, {
        op: 'radio-preview',
        direction: spec.direction,
        durationSec: spec.durationSec,
        ...(spec.cutPointsSec ? { cutPointsSec: spec.cutPointsSec } : {}),
        ...(spec.withVoice !== undefined ? { withVoice: spec.withVoice } : {}),
        ...(spec.voiceClip ? { voiceClip: segmentOf(spec.voiceClip) } : {}),
        ...requestIdOf(requestId),
      }),
      radioMix: (spec: RadioMix, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction, {
        op: 'radio-mix',
        clips: spec.clips.map(segmentOf),
        ...(spec.host ? { host: trackOf(spec.host) } : {}),
        ...(spec.ambience ? { ambience: trackOf(spec.ambience) } : {}),
        ...(spec.music ? {
          music: 'file' in spec.music
            ? trackOf(spec.music)
            : { direction: spec.music.direction, ...trackFieldsOf(spec.music) },
        } : {}),
        ...(spec.interviewTrack ? { interviewTrack: trackFieldsOf(spec.interviewTrack) } : {}),
        processing: spec.processing,
        format: spec.format,
        ...(spec.styleProfile ? { styleProfile: spec.styleProfile } : {}),
        ...requestIdOf(requestId),
      }),
      cancel: (requestId: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProductionCancel, { requestId }),
      proProbe: (requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'pro-probe', ...requestIdOf(requestId) }),
      proRenderEdit: (spec: { title?: string; aspect: ProAspect; burnSubtitles: boolean; clips: ProClip[] }, requestId?: string) =>
        ipcRenderer.invoke(DESKTOP_IPC.eventProduction, {
          op: 'pro-render-edit',
          ...(spec.title !== undefined ? { title: spec.title } : {}),
          aspect: spec.aspect,
          burnSubtitles: spec.burnSubtitles,
          clips: spec.clips.map(clip => ({
            file: input(clip.file), start: clip.start, end: clip.end,
            ...(clip.subtitle !== undefined ? { subtitle: clip.subtitle } : {}),
          })),
          ...requestIdOf(requestId),
        }),
      proBlenderHero: (spec: ProBlenderSpec, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'pro-blender-hero', ...blenderParams(spec), ...requestIdOf(requestId) }),
      proBlenderSeq: (spec: ProBlenderSpec & { heroApproved: boolean; frames?: number }, requestId?: string) =>
        ipcRenderer.invoke(DESKTOP_IPC.eventProduction, {
          op: 'pro-blender-seq', ...blenderParams(spec), heroApproved: spec.heroApproved,
          ...(spec.frames !== undefined ? { frames: spec.frames } : {}),
          ...requestIdOf(requestId),
        }),
      proCodeVideo: (spec: ProCodeVideo, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction, {
        op: 'pro-codevideo',
        aspect: spec.aspect,
        layers: spec.layers,
        plate: { file: input(spec.plate.file) },
        ...(spec.headline !== undefined ? { headline: spec.headline } : {}),
        ...(spec.heroPng !== undefined ? { heroPng: imageOf(spec.heroPng) } : {}),
        ...(spec.hero !== undefined ? { hero: spec.hero } : {}),
        ...(spec.foreground !== undefined ? {
          foreground: {
            file: input(spec.foreground.file),
            ...(spec.foreground.keyColor !== undefined ? { keyColor: spec.foreground.keyColor } : {}),
            ...(spec.foreground.similarity !== undefined ? { similarity: spec.foreground.similarity } : {}),
            ...(spec.foreground.blend !== undefined ? { blend: spec.foreground.blend } : {}),
          },
        } : {}),
        ...requestIdOf(requestId),
      }),
      multiRenderBatch: (spec: MultiRenderSpec, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction, {
        op: 'multi-render-batch',
        masterHash: spec.masterHash,
        sourceClip: { file: input(spec.sourceClip.file), start: spec.sourceClip.start, end: spec.sourceClip.end },
        rows: spec.rows.map(row => ({
          rowId: row.rowId,
          platform: row.platform,
          accountId: row.accountId,
          aspect: row.aspect,
          variables: row.variables,
          ...(row.burnOverlay !== undefined ? { burnOverlay: row.burnOverlay } : {}),
        })),
        ...requestIdOf(requestId),
      }),
      cycleQueue: (scope: string, payload: unknown, requestId?: string) => ipcRenderer.invoke(DESKTOP_IPC.eventProduction,
        { op: 'cycle-queue', scope, payload, ...requestIdOf(requestId) }),
    })
    contextBridge.exposeInMainWorld('mediaDeskMedia', (payload: unknown) => ipcRenderer.invoke(DESKTOP_IPC.studioMedia, payload))
  }
  contextBridge.exposeInMainWorld('dshOnboarding', {
    hasApiKey: () => ipcRenderer.invoke(DESKTOP_IPC.onboardingApiKey) as Promise<boolean>,
    setActive: (active: boolean) => { ipcRenderer.send(DESKTOP_IPC.onboardingActive, active) },
  })
  ipcRenderer.on(DESKTOP_IPC.enterWorkspace, () => {
    const body = document.body
    const previous = body.getAttribute('tabindex')
    body.tabIndex = -1
    body.focus({ preventScroll: true })
    if (previous === null) body.removeAttribute('tabindex')
    else body.setAttribute('tabindex', previous)
  })
  installWorkspaceCaption()
  if (process.platform === 'win32') installMandatoryUpdateOverlay()
  contextBridge.exposeInMainWorld('__DSH_DIRECTORY_PICKER__', {
    pick: () => ipcRenderer.invoke(DESKTOP_IPC.directoryPick) as Promise<string | null>,
  })
  // The composer cites dropped, picked, and pasted files and folders that
  // have a real path as `@path` references instead of uploading them; a
  // File without one (pasted bytes) answers '' and uploads as before.
  contextBridge.exposeInMainWorld('__DSH_HOST_PATHS__', {
    pathFor: (file: File) => webUtils.getPathForFile(file),
  })
  contextBridge.exposeInMainWorld('dshDesktopBoot', {
    ready: () => ipcRenderer.invoke(DESKTOP_IPC.boot) as Promise<unknown>,
    failed: (message: string) => ipcRenderer.invoke(DESKTOP_IPC.bootFailed, message) as Promise<void>,
  })
  contextBridge.exposeInMainWorld('dshPlatform', {
    open: (page: 'usage' | 'top-up', bounds: { x: number; y: number; width: number; height: number }) => ipcRenderer.invoke(PLATFORM_IPC.open, page, bounds),
    setBounds: (bounds: { x: number; y: number; width: number; height: number }) => ipcRenderer.invoke(PLATFORM_IPC.bounds, bounds),
    close: () => ipcRenderer.invoke(PLATFORM_IPC.close),
  })
}

markDocumentPlatform()
syncWindowFullscreen()
syncNativeTheme()
// Main-process IPC also verifies the owning window and top frame.
contextBridge.exposeInMainWorld('dshDesktop', location.protocol === `${SCHEME}:` && location.hostname === 'app' && process.isMainFrame ? createProductApi() : { protocolVersion: 1 })

if (location.protocol === `${SCHEME}:` && location.hostname === 'app') {
  contextBridge.exposeInMainWorld('__DSH_LOCALE__', {
    read: () => ipcRenderer.invoke(DESKTOP_IPC.localeBootstrap),
    onChange: (locale: string) => { ipcRenderer.send(DESKTOP_IPC.localeChanged, locale) },
  })
}
