import type { AccountMetricSnapshot } from "./platforms.ts";
import {
  BasePlatformAdapter,
  parseMappedFixture,
  requirePlatformDescriptor,
  type AdapterDefinition,
  type FixtureMapping,
} from "./base-adapter.ts";

const DEFINITION: AdapterDefinition = {
  descriptor: requirePlatformDescriptor("uisdc"),
  metricsUrl: "https://www.uisdc.com/api/creator/member",
  loginUrl: "https://www.uisdc.com/login",
  cookieDomains: [".uisdc.com"],
  pageOrigin: "https://www.uisdc.com",
};

const MAPPING: FixtureMapping = {
  accountName: "member.name",
  followers: "followers",
  viewsLast7d: "works.views_7d",
};

export class UisdcAdapter extends BasePlatformAdapter {
  constructor() {
    super(DEFINITION);
  }

  parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot {
    return parseMappedFixture("uisdc", fixture, capturedAt, MAPPING);
  }
}
