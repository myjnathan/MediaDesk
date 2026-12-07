import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DSH_HOME_ENV = "DSH_HOME";
export const DEFAULT_DSH_HOME_DIRNAME = ".dsh";
export const MEDIADESK_PLUGIN_ID = "mediadesk";
export const MEDIADESK_DEFAULT_SERVER_URL = "http://127.0.0.1:47890";
export const DSH_CONFIG_VERSION = 1;

export interface DshPaths {
  home: string;
  configFile: string;
  pluginsDir: string;
  pluginDir: string;
  manifestFile: string;
  entryFile: string;
}

export interface DshPluginConfig {
  enabled: boolean;
  manifest: string;
  entry: string;
  serverUrl: string;
  apiKey: string;
  tools: string[];
}

export interface DshConfig {
  version: number;
  plugins: Record<string, DshPluginConfig>;
}

export interface LoadedDshPlugin {
  paths: DshPaths;
  plugin: DshPluginConfig;
}

export interface ResolveDshHomeInput {
  env?: NodeJS.ProcessEnv;
  homedir?: string;
}

export function resolveDshHome(input: ResolveDshHomeInput = {}): string {
  const env = input.env ?? process.env;
  const homedir = input.homedir ?? os.homedir();
  const raw = env[DSH_HOME_ENV];
  if (typeof raw === "string" && raw.trim().length > 0) {
    return path.resolve(raw.trim());
  }
  return path.join(homedir, DEFAULT_DSH_HOME_DIRNAME);
}

export function resolveDshPaths(home: string): DshPaths {
  const resolved = path.resolve(home);
  const pluginDir = path.join(resolved, "plugins", MEDIADESK_PLUGIN_ID);
  return {
    home: resolved,
    configFile: path.join(resolved, "config.json"),
    pluginsDir: path.join(resolved, "plugins"),
    pluginDir,
    manifestFile: path.join(pluginDir, "manifest.json"),
    entryFile: path.join(pluginDir, "index.mjs"),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function emptyDshConfig(): DshConfig {
  return { version: DSH_CONFIG_VERSION, plugins: {} };
}

export function readDshConfig(paths: DshPaths): DshConfig {
  let raw: string;
  try {
    raw = fs.readFileSync(paths.configFile, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyDshConfig();
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`DSH config at ${paths.configFile} is not valid JSON`);
  }
  if (!isRecord(parsed)) {
    throw new Error(`DSH config at ${paths.configFile} must be a JSON object`);
  }
  const plugins = parsed.plugins === undefined ? {} : parsed.plugins;
  if (!isRecord(plugins)) {
    throw new Error(`DSH config at ${paths.configFile} has a non-object plugins field`);
  }
  return {
    version: typeof parsed.version === "number" ? parsed.version : DSH_CONFIG_VERSION,
    plugins: plugins as Record<string, DshPluginConfig>,
  };
}

export function writeDshConfig(paths: DshPaths, config: DshConfig): void {
  fs.mkdirSync(paths.home, { recursive: true });
  const temporary = `${paths.configFile}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, paths.configFile);
}

function assertPluginConfig(value: DshPluginConfig): DshPluginConfig {
  if (typeof value.serverUrl !== "string" || value.serverUrl.trim().length === 0) {
    throw new Error("installed MediaDesk plugin is missing a companion server URL");
  }
  if (typeof value.apiKey !== "string" || value.apiKey.trim().length === 0) {
    throw new Error("installed MediaDesk plugin is missing a localhost API key");
  }
  return value;
}

export function loadMediaDeskPluginConfig(dshHome: string = resolveDshHome()): LoadedDshPlugin {
  const paths = resolveDshPaths(dshHome);
  const config = readDshConfig(paths);
  const plugin = config.plugins[MEDIADESK_PLUGIN_ID];
  if (!plugin) {
    throw new Error(`MediaDesk DSH plugin is not installed under ${paths.home}`);
  }
  return { paths, plugin: assertPluginConfig(plugin) };
}
