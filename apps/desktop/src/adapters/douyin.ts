import type { AccountMetricSnapshot } from "./platforms.ts";
import {
  BasePlatformAdapter,
  parseMappedFixture,
  requirePlatformDescriptor,
  type AdapterDefinition,
  type FixtureMapping,
} from "./base-adapter.ts";

const DEFINITION: AdapterDefinition = {
  descriptor: requirePlatformDescriptor("douyin"),
  metricsUrl: "https://creator.douyin.com/creator-micro/data/overview",
  loginUrl: "https://creator.douyin.com/",
  cookieDomains: [".douyin.com"],
  pageOrigin: "https://creator.douyin.com",
};

const MAPPING: FixtureMapping = {
  accountName: "user.nickname",
  followers: "stats.follower_count",
  viewsLast7d: "metrics.play_count_7d",
};

export class DouyinAdapter extends BasePlatformAdapter {
  constructor() {
    super(DEFINITION);
  }

  parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot {
    return parseMappedFixture("douyin", fixture, capturedAt, MAPPING);
  }
}
