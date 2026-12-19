import type { IpcChannel } from "../shared/ipc-contract.ts";
import type { IpcHandler, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord } from "./ipc-result.ts";

export type PayloadValidator = (payload: unknown) => boolean;

export interface IpcDomainModule {
  readonly domain: string;
  readonly handlers: Partial<IpcHandlers>;
  readonly validators?: Partial<Record<IpcChannel, PayloadValidator>>;
}

export function requireObjectPayload(payload: unknown): boolean {
  return isRecord(payload);
}

export function requireStringField(field: string): PayloadValidator {
  return (payload) => isRecord(payload) && typeof payload[field] === "string";
}

export function withPayloadSchema(handler: IpcHandler, validate: PayloadValidator): IpcHandler {
  return async (payload) => (validate(payload) ? handler(payload) : fail("INVALID_PAYLOAD"));
}

export class IpcHandlerRegistry {
  readonly #handlers = new Map<IpcChannel, IpcHandler>();
  readonly #domains: string[] = [];

  registerDomain(module: IpcDomainModule): this {
    this.#domains.push(module.domain);
    for (const channel of Object.keys(module.handlers) as IpcChannel[]) {
      const handler = module.handlers[channel];
      if (typeof handler !== "function") continue;
      this.registerChannel(channel, handler, module.validators?.[channel]);
    }
    return this;
  }

  registerChannel(channel: IpcChannel, handler: IpcHandler, validate?: PayloadValidator): this {
    this.#handlers.set(channel, validate ? withPayloadSchema(handler, validate) : handler);
    return this;
  }

  listRegisteredDomains(): string[] {
    return [...this.#domains];
  }

  listRegisteredChannels(): IpcChannel[] {
    return [...this.#handlers.keys()];
  }

  build(): IpcHandlers {
    const table: Record<string, IpcHandler> = {};
    for (const [channel, handler] of this.#handlers) table[channel] = handler;
    return new Proxy(table, {
      get(target, property, receiver) {
        if (typeof property === "symbol") return Reflect.get(target, property, receiver);
        if (property === "then" || property === "toJSON" || property === "inspect") {
          return undefined;
        }
        if (property in target) return Reflect.get(target, property, receiver);
        return async () => fail("UNKNOWN_CHANNEL");
      },
    }) as IpcHandlers;
  }
}
