import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Check the executable renderer, not just the TypeScript copied beside it.
 * @param runtime - Unpacked MediaDesk runtime with its creator profile installed.
 */
export function verifyStudio(runtime: string): void {
  const read = (file: string) => readFileSync(join(runtime, 'node_modules/@deepseek-ai', file), 'utf8')
  const layout = read('dsh-client-ui-layout/lib/client.js')
  const files = read('dsh-client-ui-sidebar-files/lib/client.js')
  const profile = read('dsh-web-app/presets/standard.patch.yml')
  // A pre-M8 partial build had the menu action but no browser or workspace service.
  if (!layout.includes('mediadesk:workspace-files') || !files.includes('mediadesk:workspace-files')
    || !layout.includes('mediadesk:files') || !layout.includes('mediadesk:import-files')) {
    throw Error('MediaDesk: rebuild the workspace file browser and service before packaging.')
  }
  if (!layout.includes('mediadesk:work-ready') || !profile.includes('tool-mediadesk-studio')
    || !profile.includes('mediaCount') || !read('dsh-web-app/src/mediadesk-studio.mjs').includes('images:')) {
    throw Error('MediaDesk: missing direct platform draft delivery in the staged runtime.')
  }
}
