/** Native DSH model-step assembly and dispatch over a real child channel. No model, account or network. */
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const resolve = createRequire(join(process.cwd(), 'index.js')).resolve
const plugin = await import(pathToFileURL(resolve(process.argv[2])))
const host = createRequire(resolve('@deepseek-ai/dsh-tools'))
const load = name => import(pathToFileURL(host.resolve('@deepseek-ai/' + name)))
const { Context } = await load('cordis')
const { ToolStep } = await load('dsh-tools/pipeline')
const ctx = new Context()
for (const dependency of ['dsh-session-data-persisted', 'dsh-session-projection', 'dsh-system-prompt', 'dsh-tools']) {
  await ctx.plugin((await load(dependency)).default)
}
await ctx.plugin(await load('dsh-tool-registry-native'))
delete process.env.MEDIADESK_PREVIEW_HOST
plugin.apply(ctx)
if (ctx.tools.get('mediadesk_studio')) throw Error('An ordinary Host must not provide this tool')
process.env.MEDIADESK_PREVIEW_HOST = '1'
await ctx.plugin(plugin)
const tool = ctx.tools.get('mediadesk_studio')
const assembly = await ctx.systemPrompt.assemble({ toolStep: ToolStep.capture(ctx.tools) })
if (!assembly.tools.some(entry => entry.name === tool?.name)) throw Error('Tool is not visible to the model')
process.send({ type: 'catalog', name: tool.name, params: Object.keys(tool.parameters.properties), timeoutMs: tool.timeoutMs })
let controller
process.on('disconnect', () => { void ctx.fiber.dispose() })
process.on('message', async message => {
  if (message.type === 'stop') controller?.abort()
  if (message.type !== 'run') return
  controller = new AbortController()
  const { args, sessionId } = message
  const agent = sessionId ? { id: sessionId, session: { id: sessionId } } : undefined
  try {
    const { results } = await ctx.tools.execute({
      agent, signal: controller.signal, toolStep: ToolStep.capture(ctx.tools, agent),
      calls: [{ type: 'tool-call', id: randomUUID(), name: tool.name, arguments: JSON.stringify(args) }],
    })
    const result = results[0].result
    const text = result.content[0]?.text
    process.send({ type: 'outcome', ...result.isError ? { failure: result.error.message } : { text } })
  } catch (error) {
    process.send({ type: 'outcome', failure: error.message })
  }
})
