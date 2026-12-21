export const BILINGUAL_SCHEMA_VERSION = 1;

export type BilingualLayer = Array<string | number>;
export type BilingualCard = {
  id: string;
  title: string;
  caption: string;
  layers: BilingualLayer[];
  locked?: boolean;
};
export type BilingualSource = { title: string; snippet: string; url: string; date?: string };
export type BilingualXhsContent = { title: string; body: string; tags: string[]; cards: BilingualCard[] };
export type BilingualXContent = { text: string; posts: string[]; includeCards: boolean; cards: BilingualCard[] };
export type BilingualApproval = "unapproved" | "approved";
export type BilingualHistory<T> = { revision: number; at: string; content: T };
export type BilingualXhsEdition = BilingualXhsContent & {
  revision: number;
  approval: BilingualApproval;
  history: BilingualHistory<BilingualXhsContent>[];
};
export type BilingualXEdition = BilingualXContent & {
  revision: number;
  approval: BilingualApproval;
  history: BilingualHistory<BilingualXContent>[];
};
export type BilingualDocument = {
  schemaVersion: typeof BILINGUAL_SCHEMA_VERSION;
  id: string;
  goal: string;
  createdAt: string;
  updatedAt: string;
  notice: string;
  sources: BilingualSource[];
  xhs: BilingualXhsEdition;
  x: BilingualXEdition;
};
export type BilingualEditionName = "xhs" | "x";
export type BilingualSummary = {
  id: string;
  goal: string;
  updatedAt: string;
  xhs: { title: string; revision: number; approval: BilingualApproval; cards: number };
  x: { text: string; revision: number; approval: BilingualApproval; posts: number };
};
export type BilingualEdit = {
  source?: "chat" | "manual";
  cardId?: string;
  pageIndex?: number;
  title?: string;
  caption?: string;
  deckTitle?: string;
  body?: string;
  tags?: string[];
  text?: string;
  posts?: string[];
  includeCards?: boolean;
};
export type GeneratedBilingualPage = { title: string; caption: string; layers: BilingualLayer[] };
export type GeneratedBilingualEdition = {
  xhs: { title: string; body: string; tags: string[]; pages: GeneratedBilingualPage[] };
  x: { text: string; posts: string[]; includeCards?: boolean; cards?: GeneratedBilingualPage[] };
};

export type HandoffTarget = "xiaohongshu-cn" | "x-en";
export const HANDOFF_TARGETS: readonly HandoffTarget[] = ["xiaohongshu-cn", "x-en"];
export type HandoffState = "idle" | "pending" | "rejected" | "done";
export type HandoffFailure = "mismatch" | "missing" | "error";
export type HandoffVerdict = "pending" | "verified" | "rejected";
export type HandoffReadback = {
  accountId?: unknown;
  version?: unknown;
  title?: unknown;
  body?: unknown;
  text?: unknown;
  posts?: unknown;
  media?: unknown;
};
export type HandoffReceipt = {
  accountId: string;
  version: string;
  revision: number;
  digest: string;
  media: Array<{ index: number; sha256: string; size: number }>;
};
export type HandoffRecord = {
  target: HandoffTarget;
  state: HandoffState;
  revision: number;
  version: string;
  digest: string;
  attempts: number;
  at: string;
  message: string;
  unknown?: boolean;
  receipt?: HandoffReceipt;
};
export type HandoffJournal = { schemaVersion: 1; targets: Partial<Record<HandoffTarget, HandoffRecord>> };
export type HandoffResult = {
  target: HandoffTarget;
  state: HandoffState;
  message: string;
  submitted: boolean;
  reused: boolean;
  revision: number;
  version: string;
};
export type HandoffPreview = {
  target: HandoffTarget;
  platform: "xiaohongshu" | "x";
  label: string;
  mode: "local-preview";
  version: string;
  revision: number;
  approved: boolean;
  account: string;
  title?: string;
  body?: string;
  tags?: string[];
  text?: string;
  posts?: string[];
  cards: number;
  note: string;
};
export type BilingualVideoMeta = {
  revision: number;
  seconds: number;
  width: number;
  height: number;
  fps: number;
  frames: number;
  sha256: string;
  at: string;
};

export function wantsBilingualEdition(text: string): boolean {
  return /(?:小红书|红书)/.test(text)
    && /(?:英文|英语|双语|(?<![A-Za-z])X(?![A-Za-z])|推特|twitter)/i.test(text)
    && /(?:做|生成|创作|写|制作|出|改|转|整理)/.test(text);
}

export function xPreviewMode(x: { posts: string[]; text: string }): "single" | "thread" {
  const posts = x.posts.length ? x.posts : [x.text];
  return posts.length > 1 ? "thread" : "single";
}
