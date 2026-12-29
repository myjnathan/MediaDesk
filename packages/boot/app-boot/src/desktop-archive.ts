/** Identify only the embedded runtime used by packaged Desktop Host processes. */
import { isAbsolute, join, sep } from 'node:path'

/** Module directory with a trailing separator, or undefined for a loose runtime or ordinary Node. */
export function desktopArchiveModules(): string | undefined {
  if (!process.versions.electron || process.env.ELECTRON_RUN_AS_NODE !== '1' || Reflect.get(process, 'noAsar')) return
  const resources: unknown = Reflect.get(process, 'resourcesPath')
  if (typeof resources === 'string' && isAbsolute(resources)) return join(resources, 'app.asar', 'dsh', 'node_modules') + sep
}
