import type { AccountMetricSnapshot } from "./platforms.ts";
import {
  BasePlatformAdapter,
  parseMappedFixture,
  requirePlatformDescriptor,
  type AdapterDefinition,
  type FixtureMapping,
} from "./base-adapter.ts";

const DEFINITION: AdapterDefinition = {
  descriptor: requirePlatformDescriptor("xiaohongshu"),
  metricsUrl: "https://creator.xiaohongshu.com/api/creator/data/overview",
  loginUrl: "https://creator.xiaohongshu.com/login",
  cookieDomains: [".xiaohongshu.com"],
  pageOrigin: "https://creator.xiaohongshu.com",
};

const MAPPING: FixtureMapping = {
  accountName: "data.nickname",
  followers: "data.fans",
  viewsLast7d: "data.weekly_views",
};

export class XiaohongshuAdapter extends BasePlatformAdapter {
  constructor() {
    super(DEFINITION);
  }

  parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot {
    return parseMappedFixture("xiaohongshu", fixture, capturedAt, MAPPING);
  }
}
