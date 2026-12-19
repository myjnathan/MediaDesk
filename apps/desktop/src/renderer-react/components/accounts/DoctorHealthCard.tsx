// Visual counterpart to `mediadesk doctor`: six-point environment health plus
// one-click, non-destructive `media prune`. Backed only by `cli:exec`.

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Trash2, XCircle } from "lucide-react";
import type {
  DoctorCheckStatus,
  DoctorReport,
} from "../../../../../../packages/core/src/cli/commands-doctor.ts";
import type {
  MediaCacheStats,
  MediaPruneResult,
} from "../../../../../../packages/core/src/cli/commands-media.ts";
import type { CliExecResponse } from "../../../shared/ipc-cli-types.ts";
import { call, errorText } from "../../ipc.ts";
import { useShellStore, type AccountsSection } from "../../app-state.ts";

const SECTION_FOR_CHECK: Record<string, AccountsSection> = {
  "ai-provider": "ai",
  "image-provider": "ai",
  "creator-profile": "style",
  "style-guide": "style",
  "mcp-pull-only": "mcp",
};

function formatKb(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

function StatusIcon({ status }: { status: DoctorCheckStatus }) {
  if (status === "ok") return <CheckCircle2 aria-hidden="true" size={14} strokeWidth={2} />;
  if (status === "warn") return <AlertTriangle aria-hidden="true" size={14} strokeWidth={2} />;
  return <XCircle aria-hidden="true" size={14} strokeWidth={2} />;
}

export function DoctorHealthCard() {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [stats, setStats] = useState<MediaCacheStats | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState("");

  const refresh = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const [doctor, media] = await Promise.all([
        call<CliExecResponse>("cli:exec", { command: "doctor" }),
        call<CliExecResponse>("cli:exec", { command: "media stats" }),
      ]);
      if (doctor.ok) setReport(doctor.data as DoctorReport);
      else setStatusText(`体检失败：${doctor.error?.message ?? "未知错误"}`);
      if (media.ok) setStats(media.data as MediaCacheStats);
    } catch (error) {
      setStatusText(`体检失败：${errorText(error)}`);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const prune = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const response = await call<CliExecResponse>("cli:exec", {
        command: "media prune --keep 20 --days 0",
      });
      if (!response.ok) {
        setStatusText(`清理失败：${response.error?.message ?? "未知错误"}`);
        return;
      }
      const result = response.data as MediaPruneResult;
      setStatusText(`已清理 ${result.prunedCount} 个预览文件，释放 ${formatKb(result.freedBytes)}。`);
      const media = await call<CliExecResponse>("cli:exec", { command: "media stats" });
      if (media.ok) setStats(media.data as MediaCacheStats);
    } catch (error) {
      setStatusText(`清理失败：${errorText(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const jump = (checkId: string) => {
    const section = SECTION_FOR_CHECK[checkId];
    if (section) useShellStore.getState().setAccountsSection(section);
  };

  return (
    <section className="pane-section bento-card accounts-config-card doctor-health-card" id="doctor-health-card">
      <div className="section-head">
        <div>
          <h3>环境健康体检</h3>
          <p className="section-hint">模型、创作者档案、文风与 MCP 一键自检；预览清理不动草稿和全文索引。</p>
        </div>
        <span id="doctor-ready-badge" className="badge" data-overall={report?.overall ?? "warn"}>
          {report ? `${report.readyCount} / ${report.totalCount} 项就绪` : "待体检"}
        </span>
      </div>

      <div className="doctor-footer-bar">
        <button
          id="btn-doctor-refresh"
          type="button"
          className="btn small ghost"
          disabled={busy}
          onClick={() => void refresh()}
        >
          <RefreshCw aria-hidden="true" size={13} strokeWidth={1.8} />
          <span>重新体检</span>
        </button>
        <button
          id="btn-media-prune"
          type="button"
          className="btn small ghost"
          disabled={busy}
          onClick={() => void prune()}
        >
          <Trash2 aria-hidden="true" size={13} strokeWidth={1.8} />
          <span>清理预览图</span>
        </button>
      </div>

      {report ? (
        <div className="doctor-checks-grid">
          {report.checks.map((item) => (
            <div
              key={item.id}
              className="doctor-check-item"
              data-check-id={item.id}
              data-status={item.status}
            >
              <span className="doctor-check-badge" data-status={item.status}>
                <StatusIcon status={item.status} />
              </span>
              <div className="doctor-check-body">
                <span className="doctor-check-label">{item.label}</span>
                <span className="doctor-check-detail">{item.detail}</span>
              </div>
              {item.status !== "ok" && SECTION_FOR_CHECK[item.id] ? (
                <button type="button" className="btn small ghost" onClick={() => jump(item.id)}>
                  去配置
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">正在体检环境…</p>
      )}

      <div className="doctor-footer-bar">
        <span id="doctor-media-stats" className="doctor-media-stats">
          {stats
            ? `临时预览缓存：${stats.previewCount} 张（${formatKb(stats.previewBytes)}）· 清理不影响草稿与全文索引`
            : "临时预览缓存：读取中…"}
        </span>
        <span id="doctor-prune-status" className="doctor-prune-status">
          {statusText}
        </span>
      </div>
    </section>
  );
}
