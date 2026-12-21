import fs from "node:fs";
import path from "node:path";
import { LocalCredentialVault, VAULT_STORAGE_KEY } from "../vault/credential-vault.ts";
import { resolveDataDir } from "../../../../packages/core/src/storage/storage-driver.ts";
import { SqliteStorageDriver } from "../../../../packages/core/src/storage/sqlite-storage-driver.ts";
import { McpClientManager } from "../../../../packages/core/src/mcp-client/manager.ts";
import { MCP_SERVERS_FILE, protectConfigSecrets } from "../../../../packages/core/src/mcp-client/config.ts";
import { resolveVaultPassphrase, type SafeStorageLike } from "./vault-bootstrap.ts";
import { persistMcpConfigs, readMcpServerConfigs } from "./mcp-config-file.ts";
import type { SessionCaptureManager } from "./session-manager.ts";
import {ScheduleStore} from "../../../../packages/core/src/schedule/schedule-store.ts";
import {StoryCheckpointStore} from "./story-checkpoint.ts";
export interface CreateDesktopServicesOptions {
  dataDir?:string;vaultPassphrase?:string;safeStorage?:SafeStorageLike|null;
  sessions?:SessionCaptureManager;
}
function hydrateVaultFromDisk(vault: LocalCredentialVault, dataDir: string): void {
  const filePath = path.join(dataDir, VAULT_STORAGE_KEY);
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  vault.loadFromSnapshot(JSON.parse(raw));
}

export async function createDesktopServices(options: CreateDesktopServicesOptions = {}){
  const dataDir = options.dataDir ?? resolveDataDir();
  const passphrase = options.vaultPassphrase ?? resolveVaultPassphrase({ dataDir, safeStorage: options.safeStorage }).passphrase;
  const storage = new SqliteStorageDriver({ rootDir: dataDir });
  const vault = new LocalCredentialVault(passphrase, { driver: storage });
  try {
    const snapshot=storage.readJsonSync(VAULT_STORAGE_KEY);
    if(snapshot===null)hydrateVaultFromDisk(vault,dataDir);
    else vault.loadFromSnapshot(snapshot);
    const mcp = new McpClientManager({ vault, requestTimeoutMs: 30_000 });
    let migratedSecrets = false;
    for (const rawConfig of readMcpServerConfigs(path.join(dataDir, MCP_SERVERS_FILE))) {
      try {
        const { config, extracted } = protectConfigSecrets(rawConfig, vault);
        if (extracted.length > 0) migratedSecrets = true;
        mcp.upsertServer(config);
      } catch {
        console.warn(`Skipping invalid MCP server config: ${rawConfig.id}`);
      }
    }
    if (migratedSecrets) {
      await vault.flush();
      persistMcpConfigs(dataDir, mcp.listConfigs());
    }
    return {dataDir,storage,vault,mcp,sessions:options.sessions,schedule:new ScheduleStore(storage),checkpoints:new StoryCheckpointStore(Date.now,storage)};
  }catch(error){
    storage.close();
    throw error;
  }
}
