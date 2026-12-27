/** Built bridge imports and retained objects from a project outside the Harness installation. */
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import ComputerUseRegistry from '@deepseek-ai/dsh-computer-use'
import FileSystem from '@deepseek-ai/dsh-fs-local'
import { LlmAdapter, type ToolCallId, type LlmResolvedModelInfo, type StreamChunk } from '@deepseek-ai/dsh-llm'
import NodeRuntime from '@deepseek-ai/dsh-ptc-runtime-node'
import { PtcImage } from '@deepseek-ai/dsh-ptc-runtime'
import Sandbox from '@deepseek-ai/dsh-sandbox-local'
import SandboxPolicy from '@deepseek-ai/dsh-sandbox-policy'
import type { SessionId } from '@deepseek-ai/dsh-session'
import Subprocess from '@deepseek-ai/dsh-subprocess-local'
import { expect, it } from 'vitest'
import * as Cua from '../src/index.ts'
import { installNativeFixture, startFixtureHost } from './native-fixture.ts'
import { Request } from '@deepseek-ai/dsh-cua/protocol'
import { brandString } from '@deepseek-ai/dsh-brand'

const bridge = fileURLToPath(new URL('../../cua/lib/bridge.js', import.meta.url))
const bootstrap = join(dirname(fileURLToPath(import.meta.resolve('@deepseek-ai/dsh-ptc-runtime-node/package.json'))), 'lib/persistent-process.js')

class VisualAdapter extends LlmAdapter {
  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model, inputModalities: ['text', 'image'] })
  }
  stream(): AsyncIterable<StreamChunk> { throw new Error('This bridge integration does not request model generation') }
}

const application = '/System/Applications/QuickTime Player.app'
const copy = 'MediaDesk-剪辑-ff177dbf-c161-4455-b435-d7a190335a87.mp4'

// Add a playback scenario only to the private test executable. The normal
// fixture still owns transport, consent identity, and the earlier click tests.
async function addMovieWindow(helperPath: string) {
  const source = await readFile(helperPath, 'utf8')
  const marker = "    if (method === 'findApps')"
  expect(source).toContain(marker)
  const movie = `
    const moviePath = ${JSON.stringify(application)}
    if (method === 'findApps' && params.query === moviePath) {
      return [{ id: app.bundleId, displayName: app.name, identity: moviePath, isRunning: true, pid: app.pid }]
    }
    if (method === 'getApp' && params.selector === moviePath) {
      application.movie = true
      params.selector = 'test.fixture'
    }
    if (application.movie && acquired && params.appHandle === app.appHandle) {
      const video = { ...window, title: ${JSON.stringify(copy)} }
      if (method === 'listWindows') return [video]
      if (params.windowId === video.windowId) {
        if (method === 'getState') {
          const title = application.playing ? 'Pause' : 'Play'
          application.movieSnapshot = 'movie-' + (++generation)
          return { appHandle: app.appHandle, windowId: video.windowId, snapshotId: application.movieSnapshot,
            tree: ['- [3] AXButton "' + title + '"',
              '- [4] AXTextField valueWritable=true selectionWritable=true "当前时间码" = "' + (application.timecode || '00:00:00.000') + '"',
              '- [5] AXButton "下一帧"', '- [6] AXButton "上一帧"'].join('\\n'), windows: [video], truncated: false,
            elements: [{ elementId: '3', role: 'AXButton', title, value: null, description: null,
              identifier: null, bounds: [60, 80, 100, 20], actions: ['AXPress'], enabled: true }] }
        }
        if (!application.playing && params.snapshotId && params.snapshotId === application.movieSnapshot) {
          if (params.elementId === '4' && method === 'setValue' && params.value === '00:00:04.000') {
            application.timecode = params.value
            application.movieSnapshot = undefined
            return { dispatched: true, foregroundChanged: false }
          }
          if (['5', '6'].includes(params.elementId)) {
            if (method === 'listActions') return ['AXPress']
            if (method === 'invoke') {
              application.timecode = params.elementId === '5' ? '00:00:04.040' : '00:00:04.000'
              application.movieSnapshot = undefined
              return { dispatched: true, foregroundChanged: false }
            }
          }
        }
        if (params.elementId === '3' && params.snapshotId === application.movieSnapshot) {
          if (method === 'listActions') return ['AXPress']
          if (method === 'invoke') {
            application.playing = !application.playing
            application.movieSnapshot = undefined
            return { dispatched: true, foregroundChanged: false }
          }
        }
      }
    }
`
  await writeFile(helperPath, source.replace(marker, movie + marker))
}

// This lane runs after build; the fixture helper uses a POSIX shebang and never accesses the desktop.
it.skipIf(process.platform === 'win32' || !existsSync(bridge) || !existsSync(bootstrap))(
  'imports the installation-owned bridge outside the repository and retains objects with current bindings', async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'dsh-cua-external-project-'))
    const ctx = new Context()
    let closeFixture: (() => Promise<void>) | undefined
    try {
      const helperPath = await installNativeFixture(cwd)
      await addMovieWindow(helperPath)
      closeFixture = await startFixtureHost(helperPath)
      await mountAgentLoopTestDependencies(ctx)
      await ctx.plugin(FileSystem)
      await ctx.plugin(Subprocess)
      await ctx.plugin(LocalAttachmentStore, { dshHome: join(cwd, 'home') })
      await ctx.plugin(ComputerUseRegistry)
      await ctx.plugin(Sandbox)
      await ctx.plugin(SandboxPolicy)
      await ctx.plugin(NodeRuntime, { executionMode: 'persistent-in-memory', launch: { kind: 'node-script', executable: process.execPath, bootstrapPath: bootstrap } })
      await ctx.plugin(Loader)
      ctx.loader.builtins.cua = Cua
      const entry = await ctx.loader.create({ name: 'cordis:cua', config: { agentPreset: false, helperPath, allowedApps: [{ 'id': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'name': 'Fixture', 'executablePath': '/fixture/app' }] } })
      await ctx.loader.resolve(entry).fiber!.await()
      await mountAgentLoopTestHarness(ctx)
      ctx.llm.registerAdapter(['bridge-fixture'], new VisualAdapter())
      const handle = await ctx.agents.create({ sessionId: brandString<SessionId>('external-cua-project'), agentOptions: { provider: 'bridge-fixture', model: 'vision' } })
      let count = 0
      let images = 0
      const calls: Array<{ phase: string; method: string }> = []
      const run = (program: string, phase: string) => ctx.ptcRuntime.run(ctx.ptcRuntime.resolve({
        cwd, program, stateOwner: handle.agent,
        bindings: [{ global: 'tools', functions: { cua: async (args) => {
          const operation = Request.parse(args)
          calls.push({ phase, method: operation.method })
          const result = await executeToolFixture(ctx, { agent: handle.agent, signal: new AbortController().signal,
            callId: brandString<ToolCallId>(`external-cua-${++count}`), name: 'cua', arguments: operation })
          if (result.isError) throw new Error(result.error.message)
          images += result.content.filter(block => block.type === 'image').length
          const image = result.content.find(block => block.type === 'image')
          if (image !== undefined) {
            const path = ctx.attachments.imageHostPath(image.attachment)
            if (path === undefined) throw new Error('Fixture image path is unavailable')
            return new PtcImage(path, image.attachment)
          }
          return result.value
        } } }],
      }))
      expect((await run('await import("@deepseek-ai/dsh-cua/bridge")', 'unresolved')).error?.message).toContain('Cannot find package')
      const section = (await ctx.systemPrompt.assemble()).sections.find(value => value.name === 'computer-use:dsh-cua')
      const initialization = section?.text.match(/Persistent PTC initialization:\n\n```ts\n([\s\S]*?)\n```/u)?.[1]
      expect(initialization).toContain('/lib/bridge.js')
      const first = await run(`${initialization}
        var app = await cua.getApp("test.fixture");
        var win = await app.getWindow('7');
        await win.getAccessibilityTree();
        await win.click("0");
        var shot = await win.getScreenshot();
        var { readFile } = await import("node:fs/promises");
        ({ isImage: shot instanceof Image, width: shot.width, height: shot.height,
          windowId: win.windowId, byteLength: (await readFile(shot.path)).byteLength });
      `, 'first')
      expect(first.error).toBeUndefined()
      expect(first.output).toEqual([])
      expect(first.value).toEqual({ isImage: true, width: 1, height: 1, windowId: '7', byteLength: 90 })
      expect(images).toBe(1)
      expect(JSON.stringify(first)).not.toContain('iVBORw0KGgo')
      const invalid = await run('await cua.findApps(42);', 'invalid')
      expect(invalid.error?.message).toContain('findApps query:')
      expect(invalid.error?.message).not.toContain('ZodError')
      expect(invalid.error?.message).not.toContain('"origin"')
      expect(calls.filter(call => call.phase === 'invalid')).toEqual([])
      const second = await run(`
        await win.getAccessibilityTree();
        await win.click("0");
        const tree = await win.getAccessibilityTree();
        inspect(tree.includes("Count: 2"), (await cua.getCapabilities()).platform);
      `, 'second')
      expect(second.error).toBeUndefined()
      expect(second.output).toEqual([{ type: 'text', text: 'true macos\n' }])
      expect(calls.filter(call => call.phase === 'second').map(call => call.method)).toEqual(['getState', 'click', 'getState', 'getCapabilities'])
      const movie = (action: string) => 'await cua.mediaDesk(' + JSON.stringify({ application, copy, action }) + ')'
      for (const [step, expected, invoked] of [['play', 'playing', true], ['inspect', 'playing', false], ['pause', 'paused', true]] as const) {
        const result = await run(movie(step), step)
        expect(result.error).toBeUndefined()
        expect(result.value).toEqual({ status: 'observed', invoked, playback: expected })
        const operations = calls.filter(call => call.phase === step).map(call => call.method)
        expect(operations.filter(method => method === 'invoke')).toHaveLength(invoked ? 1 : 0)
        expect(operations.at(-1)).toBe('getState')
      }
      for (const [action, positionMs] of [['seek', 4000], ['nextFrame', 4040], ['previousFrame', 4000]] as const) {
        const task = { application, copy, action, ...action === 'seek' ? { positionMs } : {} }
        const result = await run('await cua.mediaDesk(' + JSON.stringify(task) + ')', action)
        expect(result.error).toBeUndefined()
        expect(result.value).toEqual({ status: 'observed', invoked: true, playback: 'paused', positionMs })
        const operations = calls.filter(call => call.phase === action).map(call => call.method)
        expect(operations.filter(method => method === 'invoke' || method === 'setValue')).toEqual([action === 'seek' ? 'setValue' : 'invoke'])
        expect(operations.at(-1)).toBe('getState')
      }
    } finally {
      try { await ctx.fiber.dispose() } finally {
        try { await closeFixture?.() } finally { await rm(cwd, { recursive: true, force: true }) }
      }
    }
  },
)
