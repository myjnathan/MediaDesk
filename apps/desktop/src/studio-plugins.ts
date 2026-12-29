/** Per-project bundle management. Only the pre-Host startup path changes installed packages. */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import {
  assertBundlePlatform, bundlePatchPaths, evaluatePluginCompatibility, loadOverlayPatches,
  readProfileManifest, readProfilePlugins, readProfileVersionExemptions,
} from '@deepseek-ai/dsh-app-boot'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import type { Dialog } from 'electron'

const labels = { install:'安装', enable:'启用', disable:'停用', remove:'卸载' } as const
type Action = keyof typeof labels
type Request = { action:Action; name:string; revision:string; source?:string; digest?:string }
type Resources = { node:string; dsh:string }
const file = (profile:string) => join(profile, '.alca-plugin-request.json')
const sha = (data:Buffer) => createHash('sha256').update(data).digest('hex')
const revision = (profile:string) => sha(readFileSync(join(profile,'package.json')))
const invalid = '请选用有效的本地 DSH 插件包，检查包名、版本、补丁和入口文件。'
const changed = '插件或项目配置已变化，请重新检查并确认。'

function allowed(name:unknown): name is string {
  return typeof name === 'string' && name.length <= 214 && !name.startsWith('@deepseek-ai/')
    && /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/u.test(name)
}

function pending(profile:string) {
  const path = file(profile)
  if (!existsSync(path)) return
  const info = lstatSync(path)
  if (!info.isFile() || info.nlink !== 1 || info.size > 16384) throw Error(changed)
  const data = JSON.parse(readFileSync(path,'utf8')) as Request
  if (!data || !allowed(data.name) || typeof data.action !== 'string' || !Object.hasOwn(labels,data.action)
      || typeof data.revision !== 'string') throw Error(changed)
  return data
}

function describe(request:Request) {
  return '待' + labels[request.action] + ' ' + request.name + '。请完全退出 Alca，再打开此项目。'
}

/** Hash the approved local package without following links or importing code. */
async function fingerprint(folder:string) {
  const hash = createHash('sha256')
  let count = 0
  let bytes = 0
  async function visit(dir:string): Promise<void> {
    for (const entry of (await readdir(dir, { withFileTypes:true })).sort((a,b) => a.name.localeCompare(b.name))) {
      if (++count > 2000 || entry.isSymbolicLink() || entry.name === 'node_modules') throw Error(invalid)
      const path = join(dir,entry.name)
      if (entry.isDirectory()) await visit(path)
      else {
        if (!entry.isFile() || (bytes += lstatSync(path).size) > 32 * 1024 * 1024) throw Error(invalid)
        hash.update(JSON.stringify([path.slice(folder.length), sha(await readFile(path))]))
      }
    }
  }
  await visit(folder)
  return hash.digest('hex')
}

function inspect(folder:string, profile:string, local:boolean) {
  if (!isAbsolute(folder) || !lstatSync(folder).isDirectory()) throw Error(invalid)
  const manifest = readProfileManifest('alca', folder)
  const { name,version,dsh } = manifest
  if (!allowed(name) || typeof version !== 'string' || !/^\d+\.\d+\.\d+[-+.\w]*$/u.test(version) || !dsh?.bundle) throw Error(invalid)
  assertBundlePlatform(dsh.bundle.platforms,process.platform)
  const issue = evaluatePluginCompatibility(manifest, readProfileVersionExemptions(profile))
  if (issue && !issue.exempted) throw Error(invalid)
  const patches = bundlePatchPaths(folder, dsh.bundle)
  if (!patches.length) throw Error(invalid)
  for (const path of patches) {
    if (!path.startsWith(folder + sep) || !lstatSync(path).isFile() || lstatSync(path).size > 1024*1024) throw Error(invalid)
    const rows = loadOverlayPatches('alca',path)
    if (!rows.length) throw Error(invalid)
    if (local) {
      for (const row of rows) {
        if (!Array.isArray(row.insert) || !row.insert.length) throw Error(invalid)
        for (const entry of row.insert) {
          if (typeof entry.name !== 'string' || !entry.name.startsWith('file:')) throw Error(invalid)
          const target = fileURLToPath(entry.name)
          if (!target.startsWith(folder + sep) || !lstatSync(target).isFile()) throw Error(invalid)
        }
      }
    }
  }
  if (local && (Object.keys(manifest.dependencies ?? {}).length || Object.keys(manifest.optionalDependencies ?? {}).length)) {
    throw Error(invalid)
  }
  return { name, version }
}

/** Desktop-only owner of native prompts, offline package operations and startup results. */
export class StudioPlugins {
  private readonly runtime: Resources
  private readonly dialog: Pick<Dialog,'showOpenDialog'|'showMessageBox'>
  private readonly failures = new Map<string,string>()
  private readonly busy = new Set<string>()

  /** @param runtime - Signed Desktop runtime. @param dialog - Electron's native dialogs. */
  constructor(runtime:Resources, dialog:Pick<Dialog,'showOpenDialog'|'showMessageBox'>) {
    this.runtime = runtime
    this.dialog = dialog
  }

  private inventory(profile:string) {
    const installAnchor = join(this.runtime.dsh,'node_modules','@deepseek-ai','dsh','package.json')
    const { dependencies,manifest } = readProfilePlugins({ profileDir:profile, binName:'alca', installAnchor })
    return dependencies.filter(row => allowed(row.name) && (row.bundle || row.enabled)).map((row) => {
      const spec = manifest.dependencies?.[row.name] ?? ''
      const source = /^(file|link):/.test(spec) ? '本地文件夹' : '外部安装'
      try {
        const { version } = inspect(join(profile,'node_modules',row.name),profile,false)
        return { name:row.name, version, source, enabled:row.enabled, unavailable:false }
      } catch {
        return { name:row.name, version:'', source, enabled:false, unavailable:true }
      }
    })
  }

  /** @param profile - Desktop profile of the requesting project. @returns Installed bundles and deferred actions. */
  list(profile:string) {
    const request = pending(profile)
    return { plugins:this.inventory(profile), pending:request ? describe(request) : '', pluginError:this.failures.get(profile) }
  }

  /** @param profile - Sender-owned profile. @param data - Renderer action without file or command arguments.
   * @returns A cancellation, refusal or durable restart notice. */
  async request(profile:string, data:Record<string,unknown>) {
    if (this.busy.has(profile)) return { ok:false, error:'请先完成当前操作。' }
    this.busy.add(profile)
    try {
      const action = data.action
      if (action === 'cancel' && pending(profile)) {
        await unlink(file(profile))
        return { ok:true, pending:'', text:'已撤销待办变更。' }
      }
      if (pending(profile)) return { ok:false, error:'请先重启或撤销当前变更。' }
      const before = revision(profile)
      const cancelled = { ok:true, text:'已取消，插件未变。' }
      let request: Request
      let detail:string
      if (action === 'install') {
        const result = await this.dialog.showOpenDialog({ title:'选择本地 DSH 插件文件夹', properties:['openDirectory'] })
        const source = result.filePaths[0]
        if (result.canceled || !source) return cancelled
        const { name,version } = inspect(source,profile,true)
        if (Object.hasOwn(readProfileManifest('alca',profile).dependencies ?? {}, name)) return { ok:false,error:'项目已安装同名包，请先核对现有插件。' }
        request = { action,name,revision:before,source,digest:await fingerprint(source) }
        detail = version + '\n' + source
      } else {
        if (action !== 'enable' && action !== 'disable' && action !== 'remove') throw Error(invalid)
        const row = this.inventory(profile).find(item => item.name === data.id)
        if (!row || (action !== 'remove' && (row.unavailable || row.enabled === (action === 'enable')))) throw Error(changed)
        request = { action,name:row.name,revision:before }
        detail = row.source + ' ' + row.version
      }
      let consequence = '插件会以你的本机权限运行，可读写文件和访问网络。仅信任已核对的来源。'
      if (action === 'remove') consequence = '移除本项目安装的包，依赖此插件的功能将不可用。保留原文件夹和项目资料。'
      if (action === 'disable') consequence = '停止在本项目加载此插件，保留安装包。'
      const label = labels[action]
      const reply = await this.dialog.showMessageBox({ type:'warning', message:label + ' ' + request.name + '？',
        detail:detail + '\n仅更改当前项目，重启后生效。' + consequence,
        buttons:['取消','确认' + label], defaultId:0, cancelId:0 })
      if (reply.response !== 1) return cancelled
      if (revision(profile) !== before) return { ok:false, error:changed }
      await writeFile(file(profile),JSON.stringify(request),{ flag:'wx',mode:0o600 })
      this.failures.delete(profile)
      return { ok:true, pending:describe(request) }
    } catch {
      return { ok:false,error:invalid }
    } finally { this.busy.delete(profile) }
  }

  private async run(profile:string, request:Request) {
    const { action,name,source } = request
    if (revision(profile) !== request.revision) throw Error(changed)
    if (action !== 'install') {
      const row = this.inventory(profile).find(item => item.name === name)
      if (!row || (action === 'enable' && row.unavailable)) throw Error(changed)
    }
    if (action === 'enable' || action === 'disable') {
      const path = join(profile,'package.json')
      await withFileLock(path, async () => {
        if (revision(profile) !== request.revision) throw Error(changed)
        const manifest = readProfileManifest('alca',profile)
        const bundles = manifest.dsh?.profile?.bundles
        if (!Array.isArray(bundles) || bundles.includes(name) === (action === 'enable')) throw Error(changed)
        const next = action === 'enable' ? [...bundles,name] : bundles.filter(item => item !== name)
        const updated = { ...manifest,dsh:{ ...manifest.dsh,profile:{ ...manifest.dsh?.profile,bundles:next } } }
        await writeFileAtomic(path,JSON.stringify(updated,null,2)+'\n',{ mode:0o600 })
      })
      return
    }
    let args = ['remove',name]
    if (action === 'install') {
      if (typeof source !== 'string' || inspect(source,profile,true).name !== name
          || request.digest !== await fingerprint(source) || Object.hasOwn(readProfileManifest('alca',profile).dependencies ?? {},name)) throw Error(changed)
      args = ['add','file:' + source,'--ignore-scripts','--offline']
    }
    const cli = join(this.runtime.dsh,'node_modules','@deepseek-ai','dsh-desktop-host','lib','cli.js')
    const home = resolve(profile,'../..')
    await promisify(execFile)(this.runtime.node,['--expose-internals',cli,'plugin','--profile','desktop',...args],{
      cwd:home, env:{ HOME:process.env.HOME, PATH:process.env.PATH, TMPDIR:process.env.TMPDIR,
        CFFIXED_USER_HOME:process.env.CFFIXED_USER_HOME, DSH_HOME:home, ELECTRON_RUN_AS_NODE:'1',
        DSH_TELEMETRY_DISABLED:'1', npm_config_ignore_scripts:'true', npm_config_offline:'true' },
    })
    const row = this.inventory(profile).find(item => item.name === name)
    if (action === 'remove' ? !!row : !row?.enabled) throw Error(changed)
  }

  /** Call only before starting this project's Host. A stale approval is consumed once.
   * @param profile - Initialized desktop profile, after release preparation. */
  async apply(profile:string): Promise<void> {
    try {
      const request = pending(profile)
      if (!request) return
      await unlink(file(profile))
      await this.run(profile,request)
    } catch {
      this.failures.set(profile,'插件变更未完成。请核对安装状态、文件夹内容与离线依赖，再重试。')
    }
  }
}
