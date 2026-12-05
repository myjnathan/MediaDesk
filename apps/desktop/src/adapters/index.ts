import type { BasePlatformAdapter } from "./base-adapter.ts";
import type { PlatformId } from "./platforms.ts";
import { SUPPORTED_PLATFORMS } from "./platforms.ts";
import { DouyinAdapter } from "./douyin.ts";
import { XiaohongshuAdapter } from "./xiaohongshu.ts";
import { WechatMpAdapter } from "./wechat-mp.ts";
import { WechatChannelsAdapter } from "./wechat-channels.ts";
import { WoshipmAdapter } from "./woshipm.ts";
import { SspaiAdapter } from "./sspai.ts";
import { UisdcAdapter } from "./uisdc.ts";
import { XAdapter } from "./x.ts";

const ADAPTER_LIST: readonly BasePlatformAdapter[] = [
  new DouyinAdapter(),
  new XiaohongshuAdapter(),
  new WechatMpAdapter(),
  new WechatChannelsAdapter(),
  new WoshipmAdapter(),
  new SspaiAdapter(),
  new UisdcAdapter(),
  new XAdapter(),
];

const adapterById = new Map<PlatformId, BasePlatformAdapter>(
  ADAPTER_LIST.map((adapter) => [adapter.descriptor.id, adapter]),
);

if (adapterById.size !== SUPPORTED_PLATFORMS.length) {
  throw new Error("Adapter registry does not cover every supported platform");
}

export const PLATFORM_ADAPTERS: Readonly<Record<PlatformId, BasePlatformAdapter>> = Object.freeze(
  Object.fromEntries(adapterById) as Record<PlatformId, BasePlatformAdapter>,
);

export function getPlatformAdapter(id: PlatformId): BasePlatformAdapter {
  const adapter = PLATFORM_ADAPTERS[id];
  if (!adapter) {
    throw new Error(`Unknown platform: ${id}`);
  }
  return adapter;
}
