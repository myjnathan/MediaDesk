import { createHash } from "node:crypto";
import type { StorageDriver } from "../storage/storage-driver.ts";
import type { DraftPushInput, DraftPushResult } from "./draft-first.ts";

type DeliveryInput = DraftPushInput & { accountId: string };
export type DeliveryReceipt =
  | { status: "pushed"; remoteDraftId: string }
  | { status: "unknown" | "not_sent"; remoteDraftId?: never };

// One writer per application. A verified destination identity must come from the
// adapter, never from a browser partition, a cookie or the platform name.
export class DraftDelivery {
  readonly #storage: Pick<StorageDriver, "readJson" | "writeJson">;
  readonly #active = new Map<string, Promise<DeliveryReceipt>>();

  constructor(storage: Pick<StorageDriver, "readJson" | "writeJson">) {
    this.#storage = storage;
  }

  send(input: DeliveryInput, send: () => Promise<DraftPushResult>): Promise<DeliveryReceipt> {
    return this.#run(input, false, async () => {
      const { remoteDraftId } = await send();
      return remoteDraftId?.trim() ? { status: "pushed", remoteDraftId } : { status: "unknown" };
    });
  }

  reconcile(input: DeliveryInput, lookup: () => Promise<DeliveryReceipt>): Promise<DeliveryReceipt> {
    return this.#run(input, true, lookup);
  }

  async #run(input: DeliveryInput, checking: boolean, action: () => Promise<DeliveryReceipt>): Promise<DeliveryReceipt> {
    const { accountId, platform, draftId, title, markdown } = input;
    if (!accountId.trim() || !draftId.trim()) throw new Error("Missing delivery identity");
    const digest = createHash("sha256").update(JSON.stringify([
      "create-draft", accountId, platform, draftId, title, markdown,
    ])).digest("hex");
    const key = `studio/delivery/${digest}.json`;
    const active = this.#active.get(key);
    if (active) return active;
    const work = this.#execute(key, checking, action);
    this.#active.set(key, work);
    try {
      return await work;
    } finally {
      this.#active.delete(key);
    }
  }

  async #execute(key: string, checking: boolean, action: () => Promise<DeliveryReceipt>): Promise<DeliveryReceipt> {
    const prior = await this.#storage.readJson<DeliveryReceipt>(key);
    if (prior?.status === "pushed" && prior.remoteDraftId?.trim()) return prior;
    if (prior !== null && prior.status !== "not_sent" && !checking) return { status: "unknown" };
    if (checking && (!prior || prior.status === "not_sent")) return { status: "not_sent" };
    // Persist before sending. A process exit during delivery must block replay.
    await this.#storage.writeJson(key, { status: "unknown" });
    let receipt: DeliveryReceipt;
    try {
      const result = await action();
      if (result.status === "pushed" && result.remoteDraftId?.trim()) {
        receipt = { status: "pushed", remoteDraftId: result.remoteDraftId };
      } else if (checking && result.status === "not_sent") {
        receipt = { status: "not_sent" };
      } else {
        return { status: "unknown" };
      }
    } catch {
      return { status: "unknown" };
    }
    await this.#storage.writeJson(key, receipt);
    return receipt;
  }
}
