/** Electron Node-mode startup, with private shell launchers scoped to package installation. */

import { delimiter, join } from 'node:path'

/**
 * Select Electron's Node mode and the shell launcher used by package scripts.
 * @param executable - Electron executable running the application.
 * @param bin - Directory containing the node shell launcher.
 * @param environment - Caller environment preserved for plugin execution.
 * @param previewHome - Isolated preview Host home applied after login-shell discovery. Disables product and feedback telemetry.
 * @returns Environment for a Node-mode child process.
 */
export function desktopNodeEnvironment(
  executable: string, bin: string | undefined, environment: NodeJS.ProcessEnv, previewHome?: string,
): NodeJS.ProcessEnv {
  return {
    ...environment,
    ...previewHome === undefined ? {} : { MEDIADESK_PREVIEW_HOST: '1', DSH_HOME: previewHome, DSH_AGENTS_HOME: join(previewHome, 'agents'), DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED' },
    ELECTRON_RUN_AS_NODE: '1',
    ...(bin === undefined ? {} : { DSH_DESKTOP_NODE_EXECUTABLE: executable, PATH: `${bin}${delimiter}${environment.PATH ?? ''}` }),
  }
}
