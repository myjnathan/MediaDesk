/** Source-checkout and installed macOS application resolution. */
import { constants } from 'node:fs'
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sourceNativeHelper, sourceNativePackage, type NativeHelperSpec } from '@deepseek-ai/dsh-cua/native-build'
import { z } from 'zod'

const NativeApplication = z.object({ bundle: z.string().regex(/^[a-f0-9]{64}$/), variant: z.literal('mediadesk').optional() }).strict()

/** Legacy signing selection accepted in profiles but ignored by the provider. */
export type SourceSigning = 'ad-hoc' | {
  /** Existing codesign certificate name or SHA-1 fingerprint, without a leading dash or whitespace. */
  identity: string
  /** Absolute keychain path. */
  keychain: string
}

/**
 * Validate the host before resolving a platform-specific application.
 * @param platform - Node host platform.
 * @param architecture - Node host architecture.
 * @returns Supported macOS architecture.
 * @throws When the current host has no native implementation.
 */
export function nativeHostArchitecture(platform: string, architecture: string): NativeHelperSpec['architecture'] {
  if (platform !== 'darwin' || (architecture !== 'arm64' && architecture !== 'x64')) throw new Error('The macOS Computer Use provider requires macOS on Apple silicon or Intel')
  return architecture
}

/**
 * Resolve a validated installed receipt to its signed application executable.
 * @param directory - Installed architecture directory containing `current.json`.
 * @param variant - Installed build kind; a development selection refuses the production MediaDesk helper.
 * @returns Absolute executable path.
 * @throws When the receipt or selected application is missing or invalid.
 */
export async function nativeExecutablePath(directory: string, variant: 'release' | 'dev'): Promise<string> {
  const path = join(directory, 'current.json')
  let receipt: z.infer<typeof NativeApplication>
  try { receipt = NativeApplication.parse(JSON.parse(await readFile(path, 'utf8'))) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    throw new Error(`Computer use helper application is missing from ${directory}; this installation does not include the signed helper`, { cause: error })
  }
  if (variant === 'dev' && receipt.variant) throw Error('Computer Use: development helper expected')
  const application = receipt.variant === 'mediadesk' ? 'MediaDesk Computer Use.app'
    : variant === 'dev' ? 'DSH Computer Use Dev.app' : 'DSH Computer Use.app'
  const executable = join(directory, receipt.bundle, application, 'Contents', 'MacOS', 'dsh-cua-native')
  await access(executable, constants.X_OK)
  return executable
}

/**
 * Resolve a local build selection or the signed application included in an installed package.
 * Electron keeps the helper beside the archive so LaunchServices can open the application bundle.
 * @param spec - Package location and host architecture.
 * @returns The executable, or undefined when the source build explicitly skipped it.
 * @throws When the selected application is missing or its receipt is invalid.
 */
export async function resolveNativeExecutable(spec: NativeHelperSpec): Promise<string | undefined> {
  if (await sourceNativePackage(spec.packageRoot, 'packages/computer-use/cua-macos')) return sourceNativeHelper(spec, 'macos')
  const directory = join(spec.packageRoot.replace(/([\\/])app\.asar(?=[\\/])/u, '$1app.asar.unpacked'), 'native', 'bin', `darwin-${spec.architecture}`)
  return nativeExecutablePath(directory, 'release')
}
