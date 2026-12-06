import type { AccountMetricSnapshot } from "./platforms.ts";
import {
  BasePlatformAdapter,
  parseMappedFixture,
  requirePlatformDescriptor,
  type AdapterDefinition,
  type FixtureMapping,
} from "./base-adapter.ts";

const DEFINITION: AdapterDefinition = {
  descriptor: requirePlatformDescriptor("x"),
  metricsUrl: "https://api.x.com/2/users/me",
  loginUrl: "https://x.com/i/oauth2/authorize",
  cookieDomains: [".x.com"],
  pageOrigin: "https://x.com",
};

const MAPPING: FixtureMapping = {
  accountName: "data.name",
  followers: "data.public_metrics.followers_count",
  viewsLast7d: "stats.impressions_7d",
};

export class XAdapter extends BasePlatformAdapter {
  constructor() {
    super(DEFINITION);
  }

  parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot {
    return parseMappedFixture("x", fixture, capturedAt, MAPPING);
  }
}
