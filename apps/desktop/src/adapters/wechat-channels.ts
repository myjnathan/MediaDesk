import type { AccountMetricSnapshot } from "./platforms.ts";
import {
  BasePlatformAdapter,
  parseMappedFixture,
  requirePlatformDescriptor,
  type AdapterDefinition,
  type FixtureMapping,
} from "./base-adapter.ts";

const DEFINITION: AdapterDefinition = {
  descriptor: requirePlatformDescriptor("wechat-channels"),
  metricsUrl: "https://channels.weixin.qq.com/platform/data/overview",
  loginUrl: "https://channels.weixin.qq.com/login.html",
  cookieDomains: [".weixin.qq.com"],
  pageOrigin: "https://channels.weixin.qq.com",
};

const MAPPING: FixtureMapping = {
  accountName: "finder.nickname",
  followers: "stat.followers",
  viewsLast7d: "stat.plays_7d",
};

export class WechatChannelsAdapter extends BasePlatformAdapter {
  constructor() {
    super(DEFINITION);
  }

  parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot {
    return parseMappedFixture("wechat-channels", fixture, capturedAt, MAPPING);
  }
}
