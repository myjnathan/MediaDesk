import type { StorageDriver } from "../storage/storage-driver.ts";
import {
  isEditorialPlatform, PLATFORM_EDITORIAL_RULES, resolvePlatformIds, type EditorialPlatformId,
} from "./platform-rules.ts";

export const CREATOR_PROFILE_KEY = "studio/CREATOR_PROFILE.json";
export const CREATOR_PROFILE_SCHEMA_VERSION = 1;

export type AudienceSophistication = "beginner" | "practitioner" | "executive" | "mixed";
export type VoicePerspective = "first-person-singular" | "first-person-plural" | "editorial-third";
export type SentenceRhythm = "punchy-short" | "mixed-asymmetrical" | "analytical-measured";
export type ComplianceProfile = "general" | "finance" | "medical" | "education" | "ecommerce";
export type PillarGoal = "reach" | "trust" | "conversion";
export type CreatorStage = "zero-to-one" | "one-to-n";

export interface CreatorIdentity {
  creatorName: string; brandName: string; role: string; niche: string; positioning: string;
  credibilityProofs: string[]; signatureViewpoints: string[];
}
export interface CreatorAudience {
  primaryPersona: string; sophistication: AudienceSophistication;
  corePainPoints: string[]; desiredOutcomes: string[]; readerContext: string;
}
export interface ContentPillar {
  id: string; name: string; weightPct: number; coreAngle: string; typicalFormats: string[]; goal: PillarGoal;
}
export interface GoldenVoiceSample { title: string; platform?: EditorialPlatformId; excerpt: string; }
export interface CreatorVoice {
  comparativeAnchors: string[]; perspective: VoicePerspective; sentenceRhythm: SentenceRhythm;
  colloquialLevel: 1 | 2 | 3 | 4 | 5; preferredLexicon: string[]; goldenSamples: GoldenVoiceSample[];
}
export interface TabooGuardrails {
  bannedWords: string[]; bannedStructures: string[]; offLimitTopics: string[];
  complianceProfile: ComplianceProfile; privateDomainPolicy: string; requireAigcDisclosure: boolean;
}
export interface PlatformMatrixNote {
  roleInMatrix: string; frequency: string; defaultCta: string; extraNotes?: string;
}
export interface PlatformStrategy {
  primaryPlatforms: EditorialPlatformId[];
  perPlatform: Partial<Record<EditorialPlatformId, PlatformMatrixNote>>;
}
export interface CreatorProfile {
  schemaVersion: 1; updatedAt: string; creatorStage: CreatorStage; monetizationMvp: string;
  opponentBenchmarks: string[]; identity: CreatorIdentity; audience: CreatorAudience;
  contentPillars: ContentPillar[]; voice: CreatorVoice; tabooGuardrails: TabooGuardrails;
  platformStrategy: PlatformStrategy;
}
export interface CreatorProfilePatch {
  creatorStage?: CreatorStage; monetizationMvp?: string; opponentBenchmarks?: string[];
  identity?: Partial<CreatorIdentity>; audience?: Partial<CreatorAudience>;
  contentPillars?: ContentPillar[]; voice?: Partial<CreatorVoice>;
  tabooGuardrails?: Partial<TabooGuardrails>; platformStrategy?: Partial<PlatformStrategy>;
}
export interface CreatorProfileDigest {
  configured: boolean; creatorName: string; niche: string;
  primaryPlatforms: EditorialPlatformId[]; pillarNames: string[]; bannedWordsCount: number;
}

const SOPHISTICATIONS: Record<AudienceSophistication, string> = {
  beginner: "入门新手", practitioner: "一线从业者", executive: "管理者/决策者", mixed: "泛兴趣/混合读者",
};
const PERSPECTIVES: Record<VoicePerspective, string> = {
  "first-person-singular": "第一人称「我」", "first-person-plural": "第一人称「我们」", "editorial-third": "客观编辑视角",
};
const RHYTHMS: Record<SentenceRhythm, string> = {
  "punchy-short": "短句强节奏", "mixed-asymmetrical": "长短句自然交错", "analytical-measured": "克制思辨长短平衡",
};
const COMPLIANCES: Record<ComplianceProfile, string> = {
  general: "通用自媒体合规", finance: "金融财经严控（禁收益承诺）", medical: "医疗健康严控（禁疗效承诺）",
  education: "教育培训严控（禁保过夸大）", ecommerce: "电商种草严控（禁极限词）",
};
const PILLAR_GOALS = new Set<PillarGoal>(["reach", "trust", "conversion"]);
const CREATOR_STAGE_LABELS: Record<CreatorStage, string> = {
  "zero-to-one": "0→1 冷启动验证（保质量与付费闭环，抑制低质日更铺量）",
  "one-to-n": "1→100 超级个体放大（人 20% 决策 + AI 80% 复用提效）",
};

const asRec = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const cleanStr = (v: unknown, max: number): string =>
  typeof v === "string" ? v.trim().slice(0, max).trim() : "";
const pickEnum = <T extends string>(v: unknown, map: Record<T, string>, fallback: T): T =>
  typeof v === "string" && Object.hasOwn(map, v) ? (v as T) : fallback;

function cleanList(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const s = cleanStr(item, maxLen);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizePillars(value: unknown): ContentPillar[] {
  if (!Array.isArray(value)) return [];
  const out: ContentPillar[] = [];
  for (const item of value) {
    const r = asRec(item);
    const name = cleanStr(r.name, 40);
    if (!name) continue;
    const w = Number(r.weightPct);
    const g = r.goal as PillarGoal;
    out.push({
      id: cleanStr(r.id, 40) || `pillar-${out.length + 1}`, name,
      weightPct: Number.isFinite(w) ? Math.min(100, Math.max(0, Math.round(w))) : 20,
      coreAngle: cleanStr(r.coreAngle, 120), typicalFormats: cleanList(r.typicalFormats, 4, 32),
      goal: PILLAR_GOALS.has(g) ? g : "trust",
    });
    if (out.length >= 6) break;
  }
  return out;
}

function normalizeSamples(value: unknown): GoldenVoiceSample[] {
  if (!Array.isArray(value)) return [];
  const out: GoldenVoiceSample[] = [];
  for (const item of value) {
    const r = asRec(item);
    const title = cleanStr(r.title, 60);
    const excerpt = cleanStr(r.excerpt, 240);
    if (!title && !excerpt) continue;
    const platform = typeof r.platform === "string" ? resolvePlatformIds(r.platform)[0] : undefined;
    out.push({ title: title || `样稿 ${out.length + 1}`, ...(platform ? { platform } : {}), excerpt });
    if (out.length >= 3) break;
  }
  return out;
}

function normalizePerPlatform(value: unknown): Partial<Record<EditorialPlatformId, PlatformMatrixNote>> {
  const out: Partial<Record<EditorialPlatformId, PlatformMatrixNote>> = {};
  for (const [key, rawNote] of Object.entries(asRec(value))) {
    const id = isEditorialPlatform(key) ? key : resolvePlatformIds(key)[0];
    if (!id) continue;
    const n = asRec(rawNote);
    const roleInMatrix = cleanStr(n.roleInMatrix, 60);
    const frequency = cleanStr(n.frequency, 40);
    const defaultCta = cleanStr(n.defaultCta, 80);
    const extraNotes = cleanStr(n.extraNotes, 120);
    if (!roleInMatrix && !frequency && !defaultCta && !extraNotes) continue;
    out[id] = { roleInMatrix, frequency, defaultCta, ...(extraNotes ? { extraNotes } : {}) };
  }
  return out;
}

export function createEmptyCreatorProfile(now: Date = new Date()): CreatorProfile {
  return {
    schemaVersion: CREATOR_PROFILE_SCHEMA_VERSION, updatedAt: now.toISOString(),
    creatorStage: "zero-to-one", monetizationMvp: "", opponentBenchmarks: [],
    identity: { creatorName: "", brandName: "", role: "", niche: "", positioning: "", credibilityProofs: [], signatureViewpoints: [] },
    audience: { primaryPersona: "", sophistication: "mixed", corePainPoints: [], desiredOutcomes: [], readerContext: "" },
    contentPillars: [],
    voice: { comparativeAnchors: [], perspective: "first-person-singular", sentenceRhythm: "mixed-asymmetrical", colloquialLevel: 3, preferredLexicon: [], goldenSamples: [] },
    tabooGuardrails: { bannedWords: [], bannedStructures: [], offLimitTopics: [], complianceProfile: "general", privateDomainPolicy: "", requireAigcDisclosure: true },
    platformStrategy: { primaryPlatforms: [], perPlatform: {} },
  };
}

export function normalizeCreatorProfile(raw: unknown, now: Date = new Date()): CreatorProfile {
  const root = asRec(raw);
  const [id, aud, v, t, s] = [asRec(root.identity), asRec(root.audience), asRec(root.voice), asRec(root.tabooGuardrails), asRec(root.platformStrategy)];
  const lvl = Number(v.colloquialLevel);
  const rawPlatforms = Array.isArray(s.primaryPlatforms)
    ? s.primaryPlatforms.filter((p): p is string => typeof p === "string")
    : typeof s.primaryPlatforms === "string" ? [s.primaryPlatforms] : [];
  return {
    schemaVersion: CREATOR_PROFILE_SCHEMA_VERSION,
    updatedAt: typeof root.updatedAt === "string" && root.updatedAt.trim() ? root.updatedAt.trim() : now.toISOString(),
    creatorStage: pickEnum(root.creatorStage, CREATOR_STAGE_LABELS, "zero-to-one"),
    monetizationMvp: cleanStr(root.monetizationMvp, 120),
    opponentBenchmarks: cleanList(root.opponentBenchmarks, 5, 60),
    identity: {
      creatorName: cleanStr(id.creatorName, 60), brandName: cleanStr(id.brandName, 60), role: cleanStr(id.role, 60),
      niche: cleanStr(id.niche, 80), positioning: cleanStr(id.positioning, 160),
      credibilityProofs: cleanList(id.credibilityProofs, 5, 80), signatureViewpoints: cleanList(id.signatureViewpoints, 5, 100),
    },
    audience: {
      primaryPersona: cleanStr(aud.primaryPersona, 120), sophistication: pickEnum(aud.sophistication, SOPHISTICATIONS, "mixed"),
      corePainPoints: cleanList(aud.corePainPoints, 6, 80), desiredOutcomes: cleanList(aud.desiredOutcomes, 6, 80),
      readerContext: cleanStr(aud.readerContext, 120),
    },
    contentPillars: normalizePillars(root.contentPillars),
    voice: {
      comparativeAnchors: cleanList(v.comparativeAnchors, 4, 80),
      perspective: pickEnum(v.perspective, PERSPECTIVES, "first-person-singular"),
      sentenceRhythm: pickEnum(v.sentenceRhythm, RHYTHMS, "mixed-asymmetrical"),
      colloquialLevel: (Number.isFinite(lvl) ? Math.min(5, Math.max(1, Math.round(lvl))) : 3) as 1 | 2 | 3 | 4 | 5,
      preferredLexicon: cleanList(v.preferredLexicon, 12, 32), goldenSamples: normalizeSamples(v.goldenSamples),
    },
    tabooGuardrails: {
      bannedWords: cleanList(t.bannedWords, 30, 32), bannedStructures: cleanList(t.bannedStructures, 10, 60),
      offLimitTopics: cleanList(t.offLimitTopics, 10, 60), complianceProfile: pickEnum(t.complianceProfile, COMPLIANCES, "general"),
      privateDomainPolicy: cleanStr(t.privateDomainPolicy, 140),
      requireAigcDisclosure: typeof t.requireAigcDisclosure === "boolean" ? t.requireAigcDisclosure : true,
    },
    platformStrategy: { primaryPlatforms: resolvePlatformIds(rawPlatforms), perPlatform: normalizePerPlatform(s.perPlatform) },
  };
}

export function isCreatorProfileConfigured(profile: CreatorProfile): boolean {
  return Boolean(
    profile.identity.creatorName || profile.identity.brandName || profile.identity.niche || profile.identity.positioning ||
    profile.audience.primaryPersona || profile.contentPillars.length > 0 || profile.platformStrategy.primaryPlatforms.length > 0 ||
    profile.voice.comparativeAnchors.length > 0 || profile.tabooGuardrails.bannedWords.length > 0 ||
    profile.monetizationMvp.length > 0 || profile.opponentBenchmarks.length > 0,
  );
}

export function mergeCreatorProfilePatch(base: CreatorProfile, patch: CreatorProfilePatch, now: Date = new Date()): CreatorProfile {
  return normalizeCreatorProfile({
    ...base, updatedAt: now.toISOString(),
    creatorStage: patch.creatorStage !== undefined ? patch.creatorStage : base.creatorStage,
    monetizationMvp: patch.monetizationMvp !== undefined ? patch.monetizationMvp : base.monetizationMvp,
    opponentBenchmarks: patch.opponentBenchmarks !== undefined ? patch.opponentBenchmarks : base.opponentBenchmarks,
    identity: { ...base.identity, ...patch.identity },
    audience: { ...base.audience, ...patch.audience },
    contentPillars: patch.contentPillars !== undefined ? patch.contentPillars : base.contentPillars,
    voice: { ...base.voice, ...patch.voice },
    tabooGuardrails: { ...base.tabooGuardrails, ...patch.tabooGuardrails },
    platformStrategy: {
      ...base.platformStrategy, ...patch.platformStrategy,
      perPlatform: { ...base.platformStrategy.perPlatform, ...patch.platformStrategy?.perPlatform },
    },
  }, now);
}

export function summarizeCreatorProfile(profile: CreatorProfile): CreatorProfileDigest {
  return {
    configured: isCreatorProfileConfigured(profile), creatorName: profile.identity.creatorName || profile.identity.brandName,
    niche: profile.identity.niche, primaryPlatforms: [...profile.platformStrategy.primaryPlatforms],
    pillarNames: profile.contentPillars.map((p) => p.name), bannedWordsCount: profile.tabooGuardrails.bannedWords.length,
  };
}

export function renderCreatorProfileSection(profile: CreatorProfile, maxChars = 1200): string | null {
  if (!isCreatorProfileConfigured(profile)) return null;
  const lines: string[] = ["## 创作者档案与人设红线（必须严格对齐）"];
  lines.push(`- 商业阶段：${CREATOR_STAGE_LABELS[profile.creatorStage]}`);
  if (profile.monetizationMvp) lines.push(`- 变现 MVP：${profile.monetizationMvp}`);
  if (profile.opponentBenchmarks.length > 0) lines.push(`- 对标对手：${profile.opponentBenchmarks.join(" / ")}`);
  const { identity: id, audience: aud, voice, tabooGuardrails: taboo, platformStrategy: ps } = profile;
  const idParts = [id.creatorName, id.brandName && id.brandName !== id.creatorName ? `品牌「${id.brandName}」` : "", id.role, id.niche ? `赛道：${id.niche}` : ""].filter(Boolean);
  if (idParts.length > 0) lines.push(`- **身份定位**：${idParts.join(" · ")}`);
  if (id.positioning) lines.push(`- **核心主张**：${id.positioning}`);
  if (id.credibilityProofs.length > 0) lines.push(`- **信任背书**：${id.credibilityProofs.join("；")}`);
  if (id.signatureViewpoints.length > 0) lines.push(`- **标志观点**：${id.signatureViewpoints.join("；")}`);
  if (aud.primaryPersona || aud.corePainPoints.length > 0) {
    lines.push(`- **目标读者**：${[`${aud.primaryPersona || "未指定"}（${SOPHISTICATIONS[aud.sophistication]}）`, aud.corePainPoints.length > 0 ? `痛点：${aud.corePainPoints.join("、")}` : "", aud.desiredOutcomes.length > 0 ? `期望：${aud.desiredOutcomes.join("、")}` : "", aud.readerContext ? `场景：${aud.readerContext}` : ""].filter(Boolean).join("；")}`);
  }
  if (profile.contentPillars.length > 0) {
    lines.push(`- **内容支柱**：${profile.contentPillars.map((p) => `${p.name}(${p.weightPct}%)${p.coreAngle ? `：${p.coreAngle}` : ""}`).join("；")}`);
  }
  lines.push(`- **声音人格**：${[voice.comparativeAnchors.length > 0 ? `参照：${voice.comparativeAnchors.join(" / ")}` : "", `${PERSPECTIVES[voice.perspective]}｜${RHYTHMS[voice.sentenceRhythm]}｜口语度 ${voice.colloquialLevel}/5`, voice.preferredLexicon.length > 0 ? `常用词：${voice.preferredLexicon.join("、")}` : ""].filter(Boolean).join("；")}`);
  for (const s of voice.goldenSamples.slice(0, 2)) {
    const plat = s.platform ? `[${PLATFORM_EDITORIAL_RULES[s.platform].label}]` : "";
    lines.push(`- **黄金样稿** ${plat}《${s.title}》：“${s.excerpt.length > 100 ? `${s.excerpt.slice(0, 99)}…` : s.excerpt}”`);
  }
  lines.push(`- **红线禁忌**：${[taboo.bannedWords.length > 0 ? `禁用词：${taboo.bannedWords.join("、")}` : "", taboo.bannedStructures.length > 0 ? `禁句式：${taboo.bannedStructures.join("、")}` : "", taboo.offLimitTopics.length > 0 ? `禁碰话题：${taboo.offLimitTopics.join("、")}` : "", `合规：${COMPLIANCES[taboo.complianceProfile]}`, taboo.privateDomainPolicy ? `私域：${taboo.privateDomainPolicy}` : "", taboo.requireAigcDisclosure ? "须标注 AIGC 来源" : ""].filter(Boolean).join("；")}`);
  if (ps.primaryPlatforms.length > 0) {
    lines.push(`- **主攻平台矩阵**：${ps.primaryPlatforms.map((p) => ps.perPlatform[p]?.roleInMatrix ? `${PLATFORM_EDITORIAL_RULES[p].label}(${ps.perPlatform[p].roleInMatrix})` : PLATFORM_EDITORIAL_RULES[p].label).join("、")}`);
  }
  const output = lines.join("\n");
  return output.length <= maxChars ? output : `${output.slice(0, Math.max(1, maxChars - 1))}…`;
}

export async function readCreatorProfile(storage: Pick<StorageDriver, "readJson">, key: string = CREATOR_PROFILE_KEY): Promise<CreatorProfile | null> {
  const raw = await storage.readJson(key);
  return raw === null || raw === undefined ? null : normalizeCreatorProfile(raw);
}

export async function writeCreatorProfile(storage: Pick<StorageDriver, "writeJson">, profile: CreatorProfile, key: string = CREATOR_PROFILE_KEY): Promise<CreatorProfile> {
  const normalized = normalizeCreatorProfile(profile);
  await storage.writeJson(key, normalized);
  return normalized;
}
