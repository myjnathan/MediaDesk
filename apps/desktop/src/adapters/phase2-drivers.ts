import type { AccountMetricSnapshot } from "./platforms.ts";
import { parseMappedFixture, type FixtureMapping } from "./base-adapter.ts";

export const PHASE2_DRIVER_PLATFORMS = [
  "wechat-channels",
  "woshipm",
  "sspai",
  "uisdc",
] as const;

export type Phase2DriverPlatform = (typeof PHASE2_DRIVER_PLATFORMS)[number];

export interface Phase2DraftConfig {
  // Authenticated creator console where the draft/editor entry link lives. The
  // driver discovers the editor from this page instead of guessing an editor URL.
  consoleUrl: string;
  linkHints: readonly string[];
  hrefHints: readonly string[];
}

export interface Phase2DriverDefinition {
  url: string;
  mapping: FixtureMapping;
  draft: Phase2DraftConfig;
}

// Same-origin creator endpoints and field mappings for the Phase-2 platforms.
// The page executor runs the fetch inside the authenticated Chromium session,
// so cookies and platform request signatures come from the page itself.
export const PHASE2_DRIVER_DEFINITIONS: Readonly<
  Record<Phase2DriverPlatform, Phase2DriverDefinition>
> = {
  "wechat-channels": {
    url: "https://channels.weixin.qq.com/platform/data/overview",
    mapping: {
      accountName: "finder.nickname",
      followers: "stat.followers",
      viewsLast7d: "stat.plays_7d",
    },
    draft: {
      consoleUrl: "https://channels.weixin.qq.com/platform",
      linkHints: ["创作", "发表", "新建", "写", "post", "create"],
      hrefHints: ["/platform/post", "/post/create", "/platform/publish", "create"],
    },
  },
  woshipm: {
    url: "https://www.woshipm.com/api/creator/profile",
    mapping: {
      accountName: "author.name",
      followers: "fans",
      viewsLast7d: "article_views_7d",
    },
    draft: {
      consoleUrl: "https://www.woshipm.com/",
      linkHints: ["写文章", "投稿", "创作", "发布文章", "新建"],
      hrefHints: ["/write", "/creator", "/article/edit", "/submit"],
    },
  },
  sspai: {
    url: "https://sspai.com/api/v1/user/me",
    mapping: {
      accountName: "user.nickname",
      followers: "followers",
      viewsLast7d: "matrix.views_7d",
    },
    draft: {
      consoleUrl: "https://sspai.com/",
      linkHints: ["写文章", "创作", "投稿", "新建", "发表"],
      hrefHints: ["/write", "/editor", "/creator", "/post"],
    },
  },
  uisdc: {
    url: "https://www.uisdc.com/api/creator/member",
    mapping: {
      accountName: "member.name",
      followers: "followers",
      viewsLast7d: "works.views_7d",
    },
    draft: {
      consoleUrl: "https://www.uisdc.com/",
      linkHints: ["发布作品", "写文章", "创作", "投稿", "新建"],
      hrefHints: ["/write", "/editor", "/creator", "/publish"],
    },
  },
};

export function isPhase2DriverPlatform(value: unknown): value is Phase2DriverPlatform {
  return (
    typeof value === "string" &&
    (PHASE2_DRIVER_PLATFORMS as readonly string[]).includes(value)
  );
}

export function buildPhase2SnapshotScript(platform: Phase2DriverPlatform): string {
  const definition = PHASE2_DRIVER_DEFINITIONS[platform];
  return `(async () => {
  const response = await fetch(${JSON.stringify(definition.url)}, { credentials: "include" });
  return {
    status: response.status,
    body: response.ok ? await response.json() : null,
  };
})()`;
}

export function parsePhase2Snapshot(
  platform: Phase2DriverPlatform,
  body: unknown,
  capturedAt: string,
): AccountMetricSnapshot {
  const fixture = typeof body === "string" ? body : JSON.stringify(body ?? null);
  return parseMappedFixture(
    platform,
    fixture,
    capturedAt,
    PHASE2_DRIVER_DEFINITIONS[platform].mapping,
  );
}

// Discovers the draft-editor entry from the authenticated creator console by
// scoring same-origin links/buttons against the platform hints. It never leaves
// the page origin, so it cannot be redirected to a look-alike domain.
export function buildPhase2DraftDiscoveryScript(platform: Phase2DriverPlatform): string {
  const config = JSON.stringify(PHASE2_DRIVER_DEFINITIONS[platform].draft);
  return `/* MEDIADESK_PHASE2_DISCOVERY */
(() => {
  const config = ${config};
  const normalize = (value) => (value || "").replace(/\\s+/g, "");
  const candidates = Array.from(document.querySelectorAll("a[href], button, [role=button]"));
  let best = null;
  for (const candidate of candidates) {
    const href = candidate.getAttribute("href");
    if (!href) continue;
    let url;
    try { url = new URL(href, location.href); } catch { continue; }
    if (url.protocol !== "https:" || url.origin !== location.origin) continue;
    const label = normalize(
      candidate.innerText ||
        candidate.getAttribute("aria-label") ||
        candidate.getAttribute("title") ||
        "",
    );
    let score = 0;
    for (const hint of config.linkHints) if (label.includes(hint)) score += 2;
    for (const hint of config.hrefHints) if (url.pathname.includes(hint)) score += 1;
    if (score <= 0) continue;
    if (!best || score > best.score) {
      best = { score, editorUrl: url.href, editorHint: label };
    }
  }
  return { editorUrl: best ? best.editorUrl : null, editorHint: best ? best.editorHint : null };
})()`;
}

export interface Phase2DraftDiscovery {
  editorUrl: string | null;
  editorHint: string | null;
}

function sameOriginHttps(candidate: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.origin !== origin) return null;
  return url.href;
}

export function parsePhase2DraftDiscovery(raw: unknown, origin: string): Phase2DraftDiscovery {
  const record = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const candidate = typeof record.editorUrl === "string" ? record.editorUrl : "";
  return {
    editorUrl: candidate ? sameOriginHttps(candidate, origin) : null,
    editorHint: typeof record.editorHint === "string" && record.editorHint.length > 0
      ? record.editorHint
      : null,
  };
}

export interface Phase2DraftContent {
  title: string;
  body: string;
}

// Fills the discovered editor page and clicks a draft-save control. Publish
// controls are explicitly excluded so the driver can never auto-publish.
export function buildPhase2DraftFillScript(input: Phase2DraftContent): string {
  const config = JSON.stringify({ title: input.title, body: input.body });
  return `/* MEDIADESK_PHASE2_FILL */
(() => {
  const input = ${config};
  const titleSelectors = [
    'input[name*="title" i]',
    'textarea[name*="title" i]',
    'input[placeholder*="标题"]',
    'input[placeholder*="title" i]',
    '[data-testid*="title" i] input',
    '.title input',
    '.title textarea',
  ];
  const bodySelectors = [
    '.ProseMirror',
    '.ql-editor',
    '[contenteditable="true"]',
    'textarea[name*="content" i]',
    'textarea[placeholder*="正文"]',
    'textarea[placeholder*="content" i]',
    '.editor textarea',
  ];
  const saveWords = ["存草稿", "保存草稿", "草稿", "暂存", "保存", "save", "draft"];
  const publishWords = ["发布", "发表", "publish", "提交审核", "定时发布"];
  const normalize = (value) => (value || "").replace(/\\s+/g, "");
  const visible = (element) =>
    Boolean(element.offsetWidth || element.offsetHeight || element.getClientRects().length);
  const pick = (selectors) => {
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      if (element && visible(element)) return element;
    }
    return null;
  };
  const fill = (element, value) => {
    if (!element) return false;
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const prototype =
        element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, "value");
      if (!setter || !setter.set) return false;
      setter.set.call(element, value);
    } else {
      element.textContent = value;
    }
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  };
  const titleElement = pick(titleSelectors);
  const bodyElement = pick(bodySelectors);
  const filledTitle = fill(titleElement, input.title);
  const filledBody = fill(bodyElement, input.body);
  let saveButton = null;
  const controls = document.querySelectorAll(
    'button, [role="button"], input[type="button"], input[type="submit"]',
  );
  for (const control of controls) {
    if (!visible(control)) continue;
    const label = normalize(
      control.innerText || control.value || control.getAttribute("aria-label") || "",
    );
    if (!label) continue;
    if (publishWords.some((word) => label.includes(word))) continue;
    if (saveWords.some((word) => label.includes(word))) {
      saveButton = control;
      break;
    }
  }
  let clickedSave = false;
  if (saveButton) {
    saveButton.click();
    clickedSave = true;
  }
  const idMatch = location.href.match(/(?:draft|article|post|write)[^0-9]*([0-9]{3,})/i);
  return {
    filledTitle,
    filledBody,
    clickedSave,
    savedAsDraft: clickedSave,
    remoteDraftId: idMatch ? idMatch[1] : null,
    editorUrl: location.href,
  };
})()`;
}

export interface Phase2DraftFill {
  filledTitle: boolean;
  filledBody: boolean;
  clickedSave: boolean;
  savedAsDraft: boolean;
  remoteDraftId?: string;
  editorUrl: string;
}

export function parsePhase2DraftFill(raw: unknown, fallbackUrl: string): Phase2DraftFill {
  const record = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const remoteDraftId =
    typeof record.remoteDraftId === "string" && record.remoteDraftId.length > 0
      ? record.remoteDraftId
      : undefined;
  return {
    filledTitle: record.filledTitle === true,
    filledBody: record.filledBody === true,
    clickedSave: record.clickedSave === true,
    savedAsDraft: record.savedAsDraft === true,
    ...(remoteDraftId ? { remoteDraftId } : {}),
    editorUrl:
      typeof record.editorUrl === "string" && record.editorUrl.length > 0
        ? record.editorUrl
        : fallbackUrl,
  };
}
