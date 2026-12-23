import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type { IpcResult } from "../apps/desktop/src/shared/ipc-contract.ts";
import { composerWorks } from "../apps/desktop/src/main/bilingual-composer.ts";
import { parseBilingualEdition } from "../apps/desktop/src/main/story-bilingual.ts";
import { creatorLibrary } from "../apps/desktop/src/main/creator-library.ts";
import { accountLocation, withLock } from "../apps/desktop/src/main/creator-library-store.ts";

const pages = JSON.parse(await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";

function edition() {
  return parseBilingualEdition(JSON.stringify({
    xhs: {
      title: "保存点授权复核",
      body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
      tags: ["摄影", "手机摄影", "雨天"],
      pages,
    },
    x: { text: X_TEXT, posts: [X_TEXT] },
  }));
}

async function setup(t: TestContext) {
  const dataDir = await mkdtemp(join(tmpdir(), "bilingual-save-scope-"));
  t.after(() => rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const material = join(dataDir, "授权素材");
  await mkdir(material, { recursive: true });
  const call = composerWorks({ dataDir } as DesktopIpcDependencies);
  const attached = await creatorLibrary(dataDir, { op: "attach", path: material }) as { folder: { id: string } };
  return { dataDir, call, folderId: attached.folder.id };
}

function saveInput(extra: Record<string, unknown>) {
  return { op: "bilingual-save", goal: "保存点授权范围测试", edition: edition(), notice: "", sources: [], ...extra };
}

test("bilingual-save rejects revoked, inactive, and unscoped attachment sources under the library lock", async (t) => {
  const { dataDir, call, folderId } = await setup(t);
  const plain = await call(saveInput({}));
  assert.equal(plain.ok, true, JSON.stringify(plain));
  const missing = await call(saveInput({ attachmentScope: { folderIds: ["fl_not-authorized"] } }));
  assert.equal(missing.ok, false, "inactive folder scope must block save");
  if (!missing.ok) assert.match(missing.error.message, /撤销授权|授权已变更/);
  const legacy = await call(saveInput({ attachmentScope: { folderIds: [], unscoped: true } }));
  assert.equal(legacy.ok, false, "legacy unscoped source must not be saved without current provenance");
  if (!legacy.ok) assert.match(legacy.error.message, /无法核对|重新选择资料/);
  const attached = await call(saveInput({ attachmentScope: { folderIds: [folderId] } }));
  assert.equal(attached.ok, true, JSON.stringify(attached));
  await creatorLibrary(dataDir, { op: "revoke", folderId });
  const revoked = await call(saveInput({ attachmentScope: { folderIds: [folderId] } }));
  assert.equal(revoked.ok, false, "revoked folder scope must block subsequent save");
  if (!revoked.ok) assert.match(revoked.error.message, /撤销授权|授权已变更/);
});

test("revoke queued before save wins the library lock and prevents persistence; a completed save stays before later revoke", async (t) => {
  const { dataDir, call, folderId } = await setup(t);
  const location = accountLocation(dataDir, "library.json", null);

  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
  const holding1 = withLock(location.file, () => firstGate);
  const revoke1 = creatorLibrary(dataDir, { op: "revoke", folderId });
  const blockedSave = call(saveInput({ attachmentScope: { folderIds: [folderId] } }));
  releaseFirst();
  await holding1;
  await revoke1;
  const blocked = await blockedSave;
  assert.equal(blocked.ok, false, "revoke acquiring lock before save must block persistence");
  const afterBlocked = await call({ op: "bilingual-list" });
  assert.equal(afterBlocked.ok && (afterBlocked.data as unknown[]).length, 0, "blocked save must not persist a work");

  const secondSetup = await setup(t);
  const winningSave = secondSetup.call(saveInput({ attachmentScope: { folderIds: [secondSetup.folderId] } }));
  const saved = await winningSave;
  assert.equal(saved.ok, true, JSON.stringify(saved));
  await creatorLibrary(secondSetup.dataDir, { op: "revoke", folderId: secondSetup.folderId });
  const listed = await secondSetup.call({ op: "bilingual-list" });
  assert.equal(listed.ok && (listed.data as unknown[]).length, 1, "a save completed before later revoke remains persisted");
});
