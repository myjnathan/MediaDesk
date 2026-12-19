import {
  CREATOR_PROFILE_KEY, createEmptyCreatorProfile, isCreatorProfileConfigured,
  mergeCreatorProfilePatch, readCreatorProfile, summarizeCreatorProfile, writeCreatorProfile,
  type ComplianceProfile, type ContentPillar, type CreatorProfilePatch, type CreatorStage,
  type GoldenVoiceSample,
} from "../agent/creator-profile.ts";
import { resolvePlatformIds } from "../agent/platform-rules.ts";
import { flagBool, flagList, flagString } from "./argv.ts";
import { cliErr, cliOk, type CliHost, type CliResult, type ParsedCliArgs } from "./types.ts";

const VALID_COMPLIANCE = new Set<ComplianceProfile>(["general", "finance", "medical", "education", "ecommerce"]);
const VALID_STAGES = new Set<CreatorStage>(["zero-to-one", "one-to-n"]);
const profileKeyOf = (host: CliHost): string => (host as { profileKey?: string }).profileKey ?? CREATOR_PROFILE_KEY;

function parseAddPillar(raw: string, existingCount: number): ContentPillar | null {
  const parts = raw.split(/[:：]/).map((item) => item.trim());
  const name = parts[0] ?? "";
  if (!name) return null;
  const w = parts[1] ? Number(parts[1]) : 25;
  return {
    id: `pillar-${existingCount + 1}`, name,
    weightPct: Number.isFinite(w) ? Math.min(100, Math.max(0, Math.round(w))) : 25,
    coreAngle: parts.slice(2).join("：").trim(), typicalFormats: [], goal: "trust",
  };
}

function parseAddSample(raw: string): GoldenVoiceSample | null {
  const parts = raw.split("|").map((item) => item.trim());
  if (parts.length < 2) return null;
  if (parts.length === 2) return parts[1] ? { title: parts[0] || "样稿", excerpt: parts[1] } : null;
  const platform = resolvePlatformIds(parts[1])[0];
  const excerpt = parts.slice(2).join("|").trim();
  return excerpt ? { title: parts[0] || "样稿", ...(platform ? { platform } : {}), excerpt } : null;
}

export async function runProfileCommand(sub: string, args: ParsedCliArgs, host: CliHost): Promise<CliResult> {
  const command = `profile ${sub}`;
  const key = profileKeyOf(host);
  const now = host.now ? host.now() : new Date();

  if (sub === "get") {
    const profile = (await readCreatorProfile(host.storage, key)) ?? createEmptyCreatorProfile(now);
    const configured = isCreatorProfileConfigured(profile);
    const section = flagString(args.flags, "section");
    if (section !== undefined) {
      const map: Record<string, unknown> = {
        identity: profile.identity, audience: profile.audience, pillars: profile.contentPillars,
        voice: profile.voice, taboo: profile.tabooGuardrails, platforms: profile.platformStrategy,
        stage: {
          creatorStage: profile.creatorStage, monetizationMvp: profile.monetizationMvp,
          opponentBenchmarks: profile.opponentBenchmarks,
        },
      };
      if (!(section in map)) return cliErr(command, "INVALID_ARGS", `无效 section：${section}（可选 identity|audience|pillars|voice|taboo|platforms|stage）`);
      return cliOk(command, { section, configured, value: map[section] });
    }
    return cliOk(command, { profile, configured, digest: summarizeCreatorProfile(profile) });
  }

  if (sub === "reset") {
    const saved = await writeCreatorProfile(host.storage, createEmptyCreatorProfile(now), key);
    return cliOk(command, { profile: saved, configured: false }, { message: "已重置创作者档案。", mutated: true });
  }

  if (sub !== "set") return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 profile 子命令：${sub || "(空)"}`);

  let current = (await readCreatorProfile(host.storage, key)) ?? createEmptyCreatorProfile(now);
  let hasMutation = false;
  const f = (k: string) => flagString(args.flags, k);
  const jsonRaw = f("json");
  if (jsonRaw !== undefined) {
    let parsed: unknown;
    try { parsed = JSON.parse(jsonRaw); } catch (error) {
      return cliErr(command, "INVALID_ARGS", `--json 解析失败：${error instanceof Error ? error.message : "格式错误"}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return cliErr(command, "INVALID_ARGS", "--json 必须是 JSON 对象。");
    }
    current = mergeCreatorProfilePatch(current, parsed as CreatorProfilePatch, now);
    hasMutation = true;
  }

  const patch: CreatorProfilePatch = {};
  const stageRaw = f("stage");
  if (stageRaw !== undefined && !VALID_STAGES.has(stageRaw as CreatorStage)) {
    return cliErr(command, "INVALID_ARGS", `无效阶段：${stageRaw}（可选 zero-to-one|one-to-n）`);
  }
  const mvpRaw = f("mvp");
  const opponentsRaw = f("opponents");
  if (stageRaw !== undefined) patch.creatorStage = stageRaw as CreatorStage;
  if (mvpRaw !== undefined) patch.monetizationMvp = mvpRaw;
  if (opponentsRaw !== undefined) {
    patch.opponentBenchmarks = opponentsRaw.split(/[,，、;；]+/).map((item) => item.trim()).filter(Boolean);
  }
  if (stageRaw !== undefined || mvpRaw !== undefined || opponentsRaw !== undefined) hasMutation = true;
  const [name, brand, role, niche, positioning] = [f("name"), f("brand"), f("role"), f("niche"), f("positioning")];
  if (name !== undefined || brand !== undefined || role !== undefined || niche !== undefined || positioning !== undefined) {
    patch.identity = {
      ...(name !== undefined ? { creatorName: name } : {}), ...(brand !== undefined ? { brandName: brand } : {}),
      ...(role !== undefined ? { role } : {}), ...(niche !== undefined ? { niche } : {}),
      ...(positioning !== undefined ? { positioning } : {}),
    };
    hasMutation = true;
  }
  const audience = f("audience");
  const painPoints = f("pain-points") !== undefined ? flagList(args.flags, "pain-points") : undefined;
  if (audience !== undefined || painPoints !== undefined) {
    patch.audience = { ...(audience !== undefined ? { primaryPersona: audience } : {}), ...(painPoints !== undefined ? { corePainPoints: painPoints } : {}) };
    hasMutation = true;
  }
  if (f("platforms") !== undefined) {
    patch.platformStrategy = { primaryPlatforms: resolvePlatformIds(flagList(args.flags, "platforms")) };
    hasMutation = true;
  }
  const complianceRaw = f("compliance");
  const aigc = flagBool(args.flags, "aigc-disclosure");
  if (complianceRaw !== undefined && !VALID_COMPLIANCE.has(complianceRaw as ComplianceProfile)) {
    return cliErr(command, "INVALID_ARGS", `无效合规级别：${complianceRaw}`);
  }
  if (f("banned-words") !== undefined || complianceRaw !== undefined || aigc !== undefined) {
    patch.tabooGuardrails = {
      ...(f("banned-words") !== undefined ? { bannedWords: flagList(args.flags, "banned-words") } : {}),
      ...(complianceRaw !== undefined ? { complianceProfile: complianceRaw as ComplianceProfile } : {}),
      ...(aigc !== undefined ? { requireAigcDisclosure: aigc } : {}),
    };
    hasMutation = true;
  }
  const [toneRaw, sampleRaw, pillarRaw] = [f("tone"), f("add-sample"), f("add-pillar")];
  if (toneRaw !== undefined || sampleRaw !== undefined) {
    const sample = sampleRaw !== undefined ? parseAddSample(sampleRaw) : null;
    if (sampleRaw !== undefined && !sample) return cliErr(command, "INVALID_ARGS", '--add-sample 格式应为 "标题|平台|节选"');
    patch.voice = {
      ...(toneRaw !== undefined ? { comparativeAnchors: toneRaw.split(/[,，;；]+/).map((s) => s.trim()).filter(Boolean) } : {}),
      ...(sample ? { goldenSamples: [...current.voice.goldenSamples, sample] } : {}),
    };
    hasMutation = true;
  }
  if (pillarRaw !== undefined) {
    const pillar = parseAddPillar(pillarRaw, current.contentPillars.length);
    if (!pillar) return cliErr(command, "INVALID_ARGS", '--add-pillar 格式应为 "名称:权重:切入点"');
    patch.contentPillars = [...current.contentPillars, pillar];
    hasMutation = true;
  }
  if (!hasMutation) return cliErr(command, "INVALID_ARGS", "请至少提供 --json 或一个档案字段参数。");

  const saved = await writeCreatorProfile(host.storage, mergeCreatorProfilePatch(current, patch, now), key);
  return cliOk(command, { profile: saved, configured: isCreatorProfileConfigured(saved), digest: summarizeCreatorProfile(saved) }, { message: "已更新创作者档案。", mutated: true });
}
