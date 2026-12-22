import { useEffect, useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { call, errorText } from "../../ipc.ts";
import { PLATFORM_OPTIONS } from "../../domain/platforms.ts";
import { sessionPhaseLabel, type SessionStatus } from "../../domain/session.ts";
import { useAppStore } from "../../state/app-store.ts";
import { Dialog } from "../Dialog.tsx";

export function AccountsDrawer() {
  const setDrawer = useAppStore((state) => state.setDrawer);
  const popDrawer = useAppStore((state) => state.popDrawer);
  const drawerStack = useAppStore((state) => state.drawerStack);
  const account = useAppStore((state) => state.account);
  const showToast = useAppStore((state) => state.showToast);
  const previousDrawer = drawerStack.length >= 2 ? drawerStack[drawerStack.length - 2] : null;
  const backLabel = previousDrawer === "delivery"
    ? "返回分发"
    : previousDrawer === "settings"
      ? "返回设置"
      : previousDrawer === "workDetail"
        ? "返回作品详情"
        : "返回工作台";
  const [statuses, setStatuses] = useState<Record<string, SessionStatus | null>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void (async () => {
      const entries = await Promise.all(
        PLATFORM_OPTIONS.map(async (platform) => {
          try {
            const status = await call<SessionStatus>("account:session", {
              op: "status",
              platform: platform.id,
            });
            return [platform.id, status] as const;
          } catch (err) {
            console.warn("无法读取平台会话状态", platform.id, err);
            return [platform.id, null] as const;
          }
        }),
      );
      if (!live) return;
      const next: Record<string, SessionStatus | null> = {};
      for (const [id, status] of entries) next[id] = status;
      setStatuses(next);
      setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, []);

  async function openLogin(platformId: string, name: string) {
    if (busyId) return;
    setBusyId(platformId);
    setError("");
    try {
      const status = await call<SessionStatus>("account:session", { op: "open", platform: platformId });
      setStatuses((previous) => ({ ...previous, [platformId]: status }));
      showToast(`已打开 ${name} 登录窗口，完成登录后点刷新。`);
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusyId(null);
    }
  }

  async function refresh(platformId: string, name: string) {
    if (busyId) return;
    setBusyId(platformId);
    setError("");
    try {
      const status = await call<SessionStatus>("account:session", { op: "refresh", platform: platformId });
      setStatuses((previous) => ({ ...previous, [platformId]: status }));
      showToast(`${name}：${sessionPhaseLabel(status.state)}`);
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Dialog title="自媒体平台账号与登录" side onClose={() => setDrawer(null)} onEscape={popDrawer}>
      <button type="button" className="soft drawer-back" onClick={popDrawer}>
        <ArrowLeft size={14} aria-hidden="true" />
        {backLabel}
      </button>
      <p className="muted-note">
        当前创作身份：{account?.currentName ?? "默认账号"}。登录窗口由系统隔离分区打开，验证码与扫码交还本人完成，不会自动公开或发布。
      </p>
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      {loading ? <p className="muted-note">正在读取平台会话状态…</p> : null}
      {PLATFORM_OPTIONS.map((platform) => {
        const status = statuses[platform.id];
        const authenticated = status?.state === "authenticated";
        const challenge = status?.challenge ? ` · 需人工验证（${status.challenge.kind}）` : "";
        return (
          <div className="detail-block" key={platform.id}>
            <div className="detail-block-head">
              <strong>{platform.name}</strong>
              <span className={authenticated ? "badge ok" : "badge"}>
                {status ? sessionPhaseLabel(status.state) : "状态未知"}
              </span>
            </div>
            <small>会话状态{challenge}</small>
            <div className="detail-block-actions">
              <button
                type="button"
                className="soft"
                disabled={busyId === platform.id}
                onClick={() => void openLogin(platform.id, platform.name)}
              >
                {status && status.state !== "idle" && status.state !== "closed" ? "重新打开登录" : "登录"}
              </button>
              <button
                type="button"
                className="soft"
                disabled={busyId === platform.id}
                onClick={() => void refresh(platform.id, platform.name)}
              >
                <RefreshCw size={13} aria-hidden="true" />
                刷新
              </button>
            </div>
          </div>
        );
      })}
      <div className="detail-footer">
        <button type="button" className="soft" onClick={() => setDrawer("avatar")}>
          管理创作身份
        </button>
        <span className="fill" />
        <button type="button" className="soft" onClick={() => setDrawer(null)}>
          关闭
        </button>
      </div>
    </Dialog>
  );
}
