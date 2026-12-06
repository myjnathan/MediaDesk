import type { AccountMetricSnapshot } from "./platforms.ts";
import {
  BasePlatformAdapter,
  parseMappedFixture,
  requirePlatformDescriptor,
  type AdapterDefinition,
  type FixtureMapping,
} from "./base-adapter.ts";

const DEFINITION: AdapterDefinition = {
  descriptor: requirePlatformDescriptor("woshipm"),
  metricsUrl: "https://www.woshipm.com/api/creator/profile",
  loginUrl: "https://www.woshipm.com/login",
  cookieDomains: [".woshipm.com"],
  pageOrigin: "https://www.woshipm.com",
};

const MAPPING: FixtureMapping = {
  accountName: "author.name",
  followers: "fans",
  viewsLast7d: "article_views_7d",
};

export class WoshipmAdapter extends BasePlatformAdapter {
  constructor() {
    super(DEFINITION);
  }

  parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot {
    return parseMappedFixture("woshipm", fixture, capturedAt, MAPPING);
  }
}
