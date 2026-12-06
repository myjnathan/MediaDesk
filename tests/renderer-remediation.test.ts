import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { WorkspaceSnapshot } from "../apps/desktop/src/shared/ipc-workspace-types.ts";
import { useWorkspaceStore } from "../apps/desktop/src/renderer-react/stores/workspace-store.ts";
import { useWorkshopStore } from "../apps/desktop/src/renderer-react/stores/workshop-store.ts";
import { INTERRUPTED_TEXT } from "../apps/desktop/src/renderer-react/domain/labels.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHELL_DIR = path.join(ROOT, "apps/desktop/src/renderer-react");

const SNAPSHOT: WorkspaceSnapshot = {
  today: { latestBriefing: null, snapshots: [], tier: "free", remaining: 0 },
  drafts: [],
  subagents: [],
  mcpServers: [],
  style: { exists: true, content: "# 写作风格\n\n保持简洁、具体。" },
};

interface Invocation {
  channel: string;
  payload: unknown;
}

function installBridge(handler: (channel: string, payload: unknown) => Promise<unknown>): Invocation[] {
  const calls: Invocation[] = [];
  (globalThis as { window?: unknown }).window = {
    creatorhub: {
      invoke(channel: string, payload: unknown): Promise<unknown> {
        calls.push({ channel, payload });
        return handler(channel, payload);
      },
    },
  };
  return calls;
}

function removeBridge(): void {
  delete (globalThis as { window?: unknown }).window;
}

function readShell(relative: string): string {
  return fs.readFileSync(path.join(SHELL_DIR, relative), "utf8");
}

test("opening STYLE.md and saving untouched preserves the saved content", async () => {
  const calls = installBridge(async (channel) =>
    channel === "workspace:snapshot" ? { ok: true, data: SNAPSHOT } : { ok: true, data: { saved: true } },
  );
  try {
    useWorkspaceStore.setState({ snapshot: SNAPSHOT, connectionInterrupted: false, statuses: {} });
    useWorkshopStore.setState({ styleOpen: false, styleDraft: null });

    useWorkshopStore.getState().toggleStyle();
    assert.equal(useWorkshopStore.getState().styleOpen, true);
    assert.equal(useWorkshopStore.getState().styleDraft, SNAPSHOT.style.content);

    await useWorkshopStore.getState().saveStyle();

    const saved = calls.find((invocation) => invocation.channel === "style:save");
    assert.deepEqual(saved?.payload, { content: SNAPSHOT.style.content });
    assert.equal(useWorkshopStore.getState().styleDraft, null);
  } finally {
    removeBridge();
  }
});

test("a failed workspace snapshot raises the global interruption and recovery clears it", async () => {
  let failing = true;
  installBridge(async (channel) => {
    if (channel !== "workspace:snapshot") return { ok: true, data: {} };
    if (failing) throw new Error("snapshot unavailable");
    return { ok: true, data: SNAPSHOT };
  });
  try {
    useWorkspaceStore.setState({ snapshot: null, connectionInterrupted: false, statuses: {} });

    await useWorkspaceStore.getState().loadSnapshot();
    assert.equal(useWorkspaceStore.getState().connectionInterrupted, true);
    assert.equal(useWorkspaceStore.getState().statuses["status-line"]?.text, INTERRUPTED_TEXT);

    failing = false;
    await useWorkspaceStore.getState().refreshSnapshot();
    assert.equal(useWorkspaceStore.getState().connectionInterrupted, false);
    assert.equal(useWorkspaceStore.getState().statuses["status-line"]?.text ?? "", "");
  } finally {
    removeBridge();
  }
});

test("the React shell surfaces the connection indicator and uses explicit batch types", () => {
  const titleBar = readShell("components/TitleBar.tsx");
  assert.match(titleBar, /connectionInterrupted/);
  assert.ok(titleBar.includes('id="global-connection-status"'));
  assert.ok(titleBar.includes('aria-live="polite"'));
  assert.ok(titleBar.includes("hidden={!connectionInterrupted}"));

  const studioPanel = readShell("components/workshop/StudioPanel.tsx");
  assert.ok(!studioPanel.includes("as never"), "StudioPanel must use shared batch result types");

  const accountsStore = readShell("stores/accounts-store.ts");
  assert.ok(!accountsStore.includes("oneTimeKey"), "accounts store must not keep dead one-time key state");

  const smoke = fs.readFileSync(path.join(ROOT, "scripts/smoke-react-e2e.mjs"), "utf8");
  assert.ok(smoke.includes("nestedCards"), "E2E must assert zero nested Bento/Platform/Session/Studio cards");
});
