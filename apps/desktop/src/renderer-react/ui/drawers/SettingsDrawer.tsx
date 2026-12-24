import { useState } from "react";
import {
  ChevronRight,
  Clock,
  Globe,
  KeyRound,
  Palette,
  Wrench,
} from "lucide-react";
import { useAppStore, type Drawer } from "../../state/app-store.ts";
import { modelStatusText } from "../../domain/model-status.ts";
import { Dialog } from "../Dialog.tsx";

const SECTIONS: Array<{
  drawer: Exclude<Drawer, null>;
  label: string;
  hint: string;
  Icon: typeof KeyRound;
}> = [
  { drawer: "api", label: "模型 API 接入", hint: "模型供应商、密钥脱敏与连接测试", Icon: KeyRound },
  { drawer: "accounts", label: "自媒体平台账号与登录", hint: "平台会话、刷新与登录窗口", Icon: Globe },
  { drawer: "tools", label: "工具中心（Skills / MCP）", hint: "联网检索、技能开关、MCP 服务器与 Computer Use 焦点检查", Icon: Wrench },
  { drawer: "background", label: "后台运行与主动性", hint: "关闭主窗口继续后台 vs 完全退出停止", Icon: Clock },
  { drawer: "appearance", label: "外观", hint: "伙伴名称、形象与头像大小", Icon: Palette },
];

export function SettingsDrawer() {
  const llmLabel = useAppStore((state) => state.llmLabel);
  const llmStatus = useAppStore((state) => state.llmStatus);
  const account = useAppStore((state) => state.account);
  const setDrawer = useAppStore((state) => state.setDrawer);
  const pushDrawer = useAppStore((state) => state.pushDrawer);
  const [workbenchSupported] = useState(() => location.protocol === "file:");
  const [workbenchEnabled] = useState(() => {
    try { return location.protocol === "file:" && localStorage.getItem("mediadesk.workbench.enable") === "1"; } catch { return false; }
  });
  function toggleWorkbench() {
    if (!workbenchSupported) return;
    try {
      localStorage.setItem("mediadesk.workbench.enable", workbenchEnabled ? "0" : "1");
      location.reload();
    } catch { /* unavailable local storage leaves the choice unchanged */ }
  }

  return (
    <Dialog title="设置" side onClose={() => setDrawer(null)}>
      <p className="muted-note">
        当前模型：{modelStatusText(llmStatus, llmLabel)} · 创作身份：{account?.currentName ?? "默认账号"}
      </p>
      {SECTIONS.map(({ drawer, label, hint, Icon }) => (
        <button
          type="button"
          key={String(drawer)}
          className="drawer-row"
          onClick={() => pushDrawer(drawer)}
        >
          <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
          <span>
            {label}
            <small>{hint}</small>
          </span>
          <ChevronRight size={16} strokeWidth={1.7} aria-hidden="true" />
        </button>
      ))}
      <p className="muted-note small">
        官方创作工作台（可选）：{workbenchEnabled ? "已启用" : "未启用"} · 仅切换当前设备入口，作品与账号不迁移；启用后可随时关闭回旧创作区。
      </p>
      <button type="button" className="soft" disabled={!workbenchSupported} aria-pressed={workbenchEnabled} onClick={toggleWorkbench}>
        {workbenchEnabled ? "关闭官方工作台并返回旧创作区" : "启用官方工作台"}
      </button>
      <p className="muted-note small">切换创作身份请点右上角头像打开个人信息面板。</p>
      <button type="button" className="soft" onClick={() => setDrawer(null)}>
        返回工作台
      </button>
    </Dialog>
  );
}
