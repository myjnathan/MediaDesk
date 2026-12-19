import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import type { DoctorReport } from "../../../../../../packages/core/src/cli/commands-doctor.ts";
import type { CliExecResponse } from "../../../shared/ipc-cli-types.ts";
import { call } from "../../ipc.ts";
import { useShellStore } from "../../app-state.ts";

export function TodayHealthBanner() {
  const [report, setReport] = useState<DoctorReport | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await call<CliExecResponse>("cli:exec", { command: "doctor" });
        if (!cancelled && response.ok) setReport(response.data as DoctorReport);
      } catch {
        // fail-soft: hide the banner when `mediadesk doctor` is unavailable
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!report || report.readyCount >= report.totalCount) return null;
  const missing = report.totalCount - report.readyCount;

  return (
    <div id="today-health-banner" className="today-health-banner" role="status">
      <Activity aria-hidden="true" size={14} strokeWidth={1.8} />
      <span>{`环境就绪 ${report.readyCount}/${report.totalCount} 项，尚有 ${missing} 项待配置`}</span>
      <button
        id="btn-today-open-doctor"
        type="button"
        className="btn small"
        onClick={() => useShellStore.getState().openAccountsSection("platforms")}
      >
        去体检配置
      </button>
    </div>
  );
}
