import type { AccountMetricSnapshot } from "./platforms.ts";
import {
  BasePlatformAdapter,
  parseMappedFixture,
  requirePlatformDescriptor,
  type AdapterDefinition,
  type FixtureMapping,
} from "./base-adapter.ts";

const DEFINITION: AdapterDefinition = {
  descriptor: requirePlatformDescriptor("sspai"),
  metricsUrl: "https://sspai.com/api/v1/user/me",
  loginUrl: "https://sspai.com/login",
  cookieDomains: [".sspai.com"],
  pageOrigin: "https://sspai.com",
};

const MAPPING: FixtureMapping = {
  accountName: "user.nickname",
  followers: "followers",
  viewsLast7d: "matrix.views_7d",
};

export class SspaiAdapter extends BasePlatformAdapter {
  constructor() {
    super(DEFINITION);
  }

  parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot {
    return parseMappedFixture("sspai", fixture, capturedAt, MAPPING);
  }
}
