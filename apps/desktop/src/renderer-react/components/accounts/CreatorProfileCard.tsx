// Creator profile editor backed by the unified `profile` CLI, so the Agent
// harness, the `mediadesk` binary and this settings card share one profile.

import { useEffect, useState } from "react";
import { Sparkles, Wand2 } from "lucide-react";
import {
  ANTI_AI_SLOP_BANNED_PHRASES,
  PLATFORM_EDITORIAL_RULES,
} from "../../../../../../packages/core/src/agent/platform-rules.ts";
import type { EditorialPlatformId } from "../../../../../../packages/core/src/agent/platform-rules.ts";
import type { CliExecResponse } from "../../../shared/ipc-cli-types.ts";
import { call, errorText } from "../../ipc.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { StatusLine } from "../StatusLine.tsx";

interface ProfileRecord {
  creatorStage?: "zero-to-one" | "one-to-n";
  monetizationMvp?: string;
  opponentBenchmarks?: string[];
  identity?: { creatorName?: string; niche?: string; positioning?: string };
  audience?: { primaryPersona?: string; corePainPoints?: string[] };
  voice?: { comparativeAnchors?: string[] };
  tabooGuardrails?: { bannedWords?: string[] };
  platformStrategy?: { primaryPlatforms?: string[] };
}

interface ProfileGetData {
  profile?: ProfileRecord;
}

interface ProfileForm {
  name: string;
  niche: string;
  positioning: string;
  audience: string;
  painPoints: string;
  platforms: string;
  voiceAnchor: string;
  bannedWords: string;
  creatorStage: "zero-to-one" | "one-to-n";
  monetizationMvp: string;
  opponents: string;
}

const LIST_SEPARATOR = "，";

const EMPTY_FORM: ProfileForm = {
  name: "", niche: "", positioning: "", audience: "",
  painPoints: "", platforms: "", voiceAnchor: "", bannedWords: "",
  creatorStage: "zero-to-one", monetizationMvp: "", opponents: "",
};

function platformLabel(id: string): string {
  return PLATFORM_EDITORIAL_RULES[id as EditorialPlatformId]?.label ?? id;
}

function sanitize(value: string): string {
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    out += code < 32 || code === 127 ? " " : ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

function quote(value: string): string {
  return `"${sanitize(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function splitList(value: string): string[] {
  return value
    .split(/[,，、;；]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function status(kind: "ok" | "error" | "warn", text: string): void {
  useWorkspaceStore.getState().setStatus("profile-status", text, kind);
}

function ProfileField(props: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="profile-field" htmlFor={props.id}>
      <span>{props.label}</span>
      <input
        id={props.id}
        className="text-input"
        value={props.value}
        placeholder={props.placeholder}
        spellCheck={false}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </label>
  );
}

export function CreatorProfileCard() {
  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);

  const bind = (key: keyof ProfileForm) => ({
    value: form[key],
    onChange: (value: string) => setForm((prev) => ({ ...prev, [key]: value })),
  });

  const applyProfile = (record: ProfileRecord | undefined) => {
    setForm({
      name: record?.identity?.creatorName ?? "",
      niche: record?.identity?.niche ?? "",
      positioning: record?.identity?.positioning ?? "",
      audience: record?.audience?.primaryPersona ?? "",
      painPoints: (record?.audience?.corePainPoints ?? []).join(LIST_SEPARATOR),
      platforms: (record?.platformStrategy?.primaryPlatforms ?? []).map(platformLabel).join(LIST_SEPARATOR),
      voiceAnchor: (record?.voice?.comparativeAnchors ?? []).join(LIST_SEPARATOR),
      bannedWords: (record?.tabooGuardrails?.bannedWords ?? []).join(LIST_SEPARATOR),
      creatorStage: record?.creatorStage === "one-to-n" ? "one-to-n" : "zero-to-one",
      monetizationMvp: record?.monetizationMvp ?? "",
      opponents: (record?.opponentBenchmarks ?? []).join(LIST_SEPARATOR),
    });
  };

  const load = async () => {
    try {
      const response = await call<CliExecResponse>("cli:exec", { command: "profile get" });
      if (!response.ok) {
        status("error", `读取档案失败：${response.error?.message ?? "未知错误"}`);
        return;
      }
      const data = response.data as ProfileGetData | undefined;
      applyProfile(data?.profile);
      setConfigured(Boolean(data?.profile));
    } catch (error) {
      status("error", `读取档案失败：${errorText(error)}`);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    status("warn", "正在保存档案…");
    try {
      const args: string[] = ["profile", "set"];
      const push = (flag: string, value: string) => {
        args.push(`--${flag}`, quote(value));
      };
      push("name", form.name);
      push("niche", form.niche);
      push("positioning", form.positioning);
      push("audience", form.audience);
      push("pain-points", form.painPoints);
      push("platforms", form.platforms);
      push("tone", form.voiceAnchor);
      push("banned-words", form.bannedWords);
      push("stage", form.creatorStage);
      push("mvp", form.monetizationMvp);
      push("opponents", form.opponents);
      const response = await call<CliExecResponse>("cli:exec", { command: args.join(" ") });
      if (!response.ok) {
        status("error", `保存失败：${response.error?.message ?? "未知错误"}`);
        return;
      }
      applyProfile((response.data as ProfileGetData | undefined)?.profile);
      setConfigured(true);
      status("ok", "创作者档案已保存，Pi 助手将按此口径写作。");
    } catch (error) {
      status("error", `保存失败：${errorText(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const seedAntiSlop = () => {
    const merged = new Set([...splitList(form.bannedWords), ...ANTI_AI_SLOP_BANNED_PHRASES]);
    setForm((prev) => ({ ...prev, bannedWords: [...merged].join(LIST_SEPARATOR) }));
    status("warn", "已填入反 AI 套话清单，记得保存档案。");
  };

  const infer = () => {
    status("warn", "已将画像推断请求发送至 Pi 助手，确认后点保存。");
    void useWorkshopStore.getState().runPlaybook("optimize-style");
  };

  return (
    <section className="pane-section bento-card accounts-config-card" id="creator-profile-card">
      <div className="section-head">
        <div>
          <h3>创作者档案 · 人设红线</h3>
          <p className="section-hint">
            身份、受众与红线会注入每一轮 Pi 助手提示，统一口径并规避平台合规风险。
          </p>
        </div>
        <span className="count" id="profile-configured-badge">
          {configured ? "已配置" : "未配置"}
        </span>
      </div>
      <div className="profile-form-grid">
        <ProfileField id="profile-creator-name" label="创作者名称" placeholder="例：林深" {...bind("name")} />
        <ProfileField id="profile-niche" label="垂直赛道" placeholder="例：AI 效率工具实测" {...bind("niche")} />
        <ProfileField id="profile-positioning" label="核心主张" placeholder="一句话说清你替读者解决什么" {...bind("positioning")} />
        <ProfileField id="profile-audience" label="目标读者" placeholder="例：想用 AI 提效的产品经理" {...bind("audience")} />
        <ProfileField id="profile-pain-points" label="读者痛点" placeholder="多个用「，」分隔" {...bind("painPoints")} />
        <ProfileField id="profile-platforms" label="主攻平台" placeholder="例：小红书，微信公众号" {...bind("platforms")} />
        <label className="profile-field" htmlFor="profile-stage">
          <span>商业阶段</span>
          <select
            id="profile-stage"
            className="text-input"
            value={form.creatorStage}
            onChange={(event) =>
              setForm((prev) => ({ ...prev, creatorStage: event.target.value as ProfileForm["creatorStage"] }))
            }
          >
            <option value="zero-to-one">0→1 冷启动验证（保精品、防盲目日更）</option>
            <option value="one-to-n">1→100 超级个体（AI Skill 规模放大）</option>
          </select>
        </label>
        <ProfileField id="profile-mvp" label="变现 MVP" placeholder="例：1v1 咨询 ¥199 / 专栏资料包" {...bind("monetizationMvp")} />
        <ProfileField id="profile-voice-anchor" label="声音参照" placeholder="例：少数派，晚点 LatePost" {...bind("voiceAnchor")} />
        <ProfileField id="profile-opponents" label="对标对手" placeholder="1v1 单人变现账号，逗号分隔" {...bind("opponents")} />
        <ProfileField id="profile-banned-words" label="禁用词红线" placeholder="多个用「，」分隔" {...bind("bannedWords")} />
      </div>
      <div className="button-row wrap">
        <button id="btn-profile-seed-antislop" type="button" className="btn" onClick={seedAntiSlop}>
          <Sparkles aria-hidden="true" size={13} strokeWidth={1.8} />
          <span>注入反 AI 套话红线</span>
        </button>
        <button id="btn-profile-save" type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
          保存档案
        </button>
        <button id="btn-profile-infer" type="button" className="btn" disabled={busy} onClick={infer}>
          <Wand2 aria-hidden="true" size={13} strokeWidth={1.8} />
          <span>让 Pi 推断画像</span>
        </button>
      </div>
      <StatusLine id="profile-status" className="status-line profile-status" />
    </section>
  );
}
