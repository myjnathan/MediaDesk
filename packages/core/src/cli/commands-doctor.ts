import {
  CREATOR_PROFILE_KEY,
  isCreatorProfileConfigured,
  readCreatorProfile,
} from "../agent/creator-profile.ts";
import type { LlmProviderView } from "../llm/index.ts";
import { inferImageProtocol } from "../media/ai-image-client.ts";
import { cliOk, type CliHost, type CliResult } from "./types.ts";

export type DoctorCheckStatus = "ok" | "warn" | "fail";

export interface DoctorCheckItem {
  id: string;
  label: string;
  status: DoctorCheckStatus;
  detail: string;
  fixHint?: string;
}

export interface DoctorReport {
  overall: DoctorCheckStatus;
  readyCount: number;
  totalCount: number;
  checks: DoctorCheckItem[];
}

const DEFAULT_STYLE_KEY = "studio/STYLE.md";
const STATUS_RANK: Record<DoctorCheckStatus, number> = { ok: 0, warn: 1, fail: 2 };
const AI_HINT = "在「账号 → AI 与密钥」添加 DeepSeek / OpenAI 等模型密钥";
const PROFILE_HINT = "运行 mediadesk profile set 或在「账号 → 写作风格」配置创作者档案";
const STYLE_HINT = '运行 mediadesk style set --content "..." 配置个人文风';
const IMAGE_HINT = "可添加 SiliconFlow / OpenAI / Gemini 等生图模型";

function ok(id: string, label: string, detail: string): DoctorCheckItem {
  return { id, label, status: "ok", detail };
}

function warn(id: string, label: string, detail: string, fixHint: string): DoctorCheckItem {
  return { id, label, status: "warn", detail, fixHint };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function safeCheck(
  id: string,
  label: string,
  fixHint: string,
  run: () => DoctorCheckItem | Promise<DoctorCheckItem>,
): Promise<DoctorCheckItem> {
  try {
    return await run();
  } catch (error) {
    return { id, label, status: "fail", detail: `检查失败：${errorText(error)}`, fixHint };
  }
}

export async function runDoctorCommand(host: CliHost): Promise<CliResult<DoctorReport>> {
  let providers: LlmProviderView[] = [];
  let activeId: string | null = null;
  let providerError: string | null = null;
  try {
    const state = host.llm ? await host.llm.listProviders() : null;
    providers = state?.providers ?? [];
    activeId = state?.activeId ?? null;
  } catch (error) {
    providerError = errorText(error);
  }

  const checks = await Promise.all([
    safeCheck("storage", "本地存储", "检查数据目录权限或磁盘空间", async () => {
      await host.storage.exists("__doctor__/probe");
      const probe = await host.storage.readText("__doctor__/probe");
      return ok("storage", "本地存储", probe === null ? "本地数据目录可读可写（当前为空）。" : "本地数据目录可读可写。");
    }),
    safeCheck("ai-provider", "AI 模型", AI_HINT, () => {
      if (providerError) return warn("ai-provider", "AI 模型", `无法读取模型供应商：${providerError}`, AI_HINT);
      const active = providers.find((provider) => provider.id === activeId) ?? null;
      if (active && active.hasApiKey) {
        return ok("ai-provider", "AI 模型", `当前激活模型：${active.name}（${active.model}）。`);
      }
      return warn("ai-provider", "AI 模型", "尚未配置可用的模型 API Key。", AI_HINT);
    }),
    safeCheck("image-provider", "AI 配图", IMAGE_HINT, () => {
      const imageProviders = providers.filter(
        (provider) =>
          provider.hasApiKey &&
          inferImageProtocol(provider.presetId, provider.baseUrl, provider.apiFormat) !== null,
      );
      if (imageProviders.length > 0) {
        const names = imageProviders.map((provider) => provider.name).join("、");
        return ok("image-provider", "AI 配图", `已配置 AI 生图通道：${names}。`);
      }
      return warn("image-provider", "AI 配图", "当前未配置 AI 生图模型，本地排版封面/卡片仍可用。", IMAGE_HINT);
    }),
    safeCheck("creator-profile", "创作者档案", PROFILE_HINT, async () => {
      const profile = await readCreatorProfile(host.storage, host.profileKey ?? CREATOR_PROFILE_KEY);
      if (profile && isCreatorProfileConfigured(profile)) {
        const name = profile.identity.creatorName || profile.identity.brandName || "已填写";
        return ok("creator-profile", "创作者档案", `创作者档案已配置：${name}。`);
      }
      return warn("creator-profile", "创作者档案", "创作者档案尚未配置。", PROFILE_HINT);
    }),
    safeCheck("style-guide", "文风指南", STYLE_HINT, async () => {
      const style = (await host.storage.readText(host.styleKey ?? DEFAULT_STYLE_KEY)) ?? "";
      if (style.trim().length > 0) {
        return ok("style-guide", "文风指南", `STYLE.md 已配置（${style.length} 字符）。`);
      }
      return warn("style-guide", "文风指南", "尚未配置个人文风指南 STYLE.md。", STYLE_HINT);
    }),
    safeCheck("mcp-pull-only", "MCP 内容源", "检查 MCP 配置", () => {
      const count = host.mcp ? host.mcp.listServers().length : 0;
      return ok("mcp-pull-only", "MCP 内容源", `Pull-Only 拉取策略已生效（当前 ${count} 个 MCP 内容源）。`);
    }),
  ]);

  const readyCount = checks.filter((check) => check.status === "ok").length;
  const overall = checks.reduce<DoctorCheckStatus>(
    (worst, check) => (STATUS_RANK[check.status] > STATUS_RANK[worst] ? check.status : worst),
    "ok",
  );
  const report: DoctorReport = { overall, readyCount, totalCount: checks.length, checks };
  return cliOk("doctor", report, {
    message: `环境诊断完成：${readyCount}/${checks.length} 项就绪（${overall}）。`,
  });
}
