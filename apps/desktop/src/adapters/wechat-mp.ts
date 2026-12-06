import type { AccountMetricSnapshot } from "./platforms.ts";
import {
  BasePlatformAdapter,
  parseMappedFixture,
  requirePlatformDescriptor,
  type AdapterDefinition,
  type FixtureMapping,
} from "./base-adapter.ts";

const DEFINITION: AdapterDefinition = {
  descriptor: requirePlatformDescriptor("wechat-mp"),
  metricsUrl: "https://mp.weixin.qq.com/misc/useranalysis",
  loginUrl: "https://mp.weixin.qq.com/",
  cookieDomains: [".qq.com"],
  pageOrigin: "https://mp.weixin.qq.com",
};

const MAPPING: FixtureMapping = {
  accountName: "account.nick_name",
  followers: "stat.total_followers",
  viewsLast7d: "stat.weekly_reads",
};

export class WechatMpAdapter extends BasePlatformAdapter {
  constructor() {
    super(DEFINITION);
  }

  parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot {
    return parseMappedFixture("wechat-mp", fixture, capturedAt, MAPPING);
  }
}
