import { useEffect } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Monitor,
  Play,
  Power,
  RefreshCw,
  ShieldAlert,
  Square,
  Trash2,
  Wifi,
} from "lucide-react";
import { useTailRemoteStore } from "../../stores/tailremote-store.ts";
import { StatusLine } from "../StatusLine.tsx";
import { TailRemoteQrCard } from "./TailRemoteQrCard.tsx";

export function TailRemoteSection() {
  const status = useTailRemoteStore((state) => state.status);
  const busy = useTailRemoteStore((state) => state.busy);
  const directPort = useTailRemoteStore((state) => state.directPort);
  const wakeTarget = useTailRemoteStore((state) => state.wakeTarget);
  const loadStatus = useTailRemoteStore((state) => state.loadStatus);
  const setDirectPort = useTailRemoteStore((state) => state.setDirectPort);
  const setWakeTarget = useTailRemoteStore((state) => state.setWakeTarget);
  const install = useTailRemoteStore((state) => state.install);
  const start = useTailRemoteStore((state) => state.start);
  const stop = useTailRemoteStore((state) => state.stop);
  const openNativeApp = useTailRemoteStore((state) => state.openNativeApp);
  const toggleDirect = useTailRemoteStore((state) => state.toggleDirect);
  const rotateDirectToken = useTailRemoteStore((state) => state.rotateDirectToken);
  const addVirtualDisplay = useTailRemoteStore((state) => state.addVirtualDisplay);
  const removeVirtualDisplay = useTailRemoteStore((state) => state.removeVirtualDisplay);
  const wakePeer = useTailRemoteStore((state) => state.wakePeer);
  const copyShareUrl = useTailRemoteStore((state) => state.copyShareUrl);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const installed = status?.installed ?? false;
  const running = status?.running ?? false;
  const busyNow = busy !== null;
  const virtualDisplays = (status?.displays ?? []).filter((d) => d.isVirtual);
  const isTailscaleUrl = Boolean(status?.url && status.shareUrl === status.url);

  return (
    <section id="tailremote-panel" className="pane-section bento-card accounts-config-card tailremote-panel">
      <div className="section-head">
        <div>
          <h3>TailRemote 远程桌面（0.5 MB 原生 P2P）</h3>
          <p className="section-hint">
            零中转 120fps 硬件 HEVC 远程控制，手机 / 平板 / 电脑浏览器扫码即连，无需额外安装客户端。
          </p>
        </div>

        <div className="button-row">
          <span
            id="tailremote-run-badge"
            className="tailremote-pill"
            data-tone={running ? "ok" : installed ? "muted" : "warn"}
          >
            {running
              ? `● 运行中${status?.version ? ` v${status.version}` : ""}`
              : installed
                ? "已安装 · 未启动"
                : "未安装"}
          </span>

          {!installed ? (
            <button
              id="btn-tailremote-install"
              type="button"
              className="btn small primary"
              disabled={busyNow || status?.platformSupported === false}
              onClick={() => void install()}
            >
              <Download aria-hidden="true" size={13} strokeWidth={2} />
              {busy === "install" ? "校验安装中…" : "一键安装 (0.5 MB)"}
            </button>
          ) : running ? (
            <button
              id="btn-tailremote-stop"
              type="button"
              className="btn small"
              disabled={busyNow}
              onClick={() => void stop()}
            >
              <Square aria-hidden="true" size={12} strokeWidth={2} />
              停止服务
            </button>
          ) : (
            <button
              id="btn-tailremote-start"
              type="button"
              className="btn small primary"
              disabled={busyNow}
              onClick={() => void start()}
            >
              <Play aria-hidden="true" size={12} strokeWidth={2} />
              {busy === "start" ? "启动中…" : "启动服务"}
            </button>
          )}

          <button
            id="btn-tailremote-open-app"
            type="button"
            className="btn small"
            disabled={busyNow}
            onClick={() => void openNativeApp()}
          >
            <ExternalLink aria-hidden="true" size={12} strokeWidth={1.8} />
            {installed ? "原生窗口与授权" : "官方下载页"}
          </button>

          <button
            id="btn-tailremote-refresh"
            type="button"
            className="btn small ghost"
            disabled={busyNow}
            aria-label="刷新 TailRemote 状态"
            onClick={() => void loadStatus()}
          >
            <RefreshCw aria-hidden="true" size={13} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      {status?.installHint && !installed ? (
        <p className="tailremote-hint-line">{status.installHint}</p>
      ) : null}

      {running ? (
        <div className="tailremote-perm-row">
          <span className="tailremote-pill" data-tone={status?.screenRecording ? "ok" : "error"}>
            {status?.screenRecording ? (
              <CheckCircle2 aria-hidden="true" size={12} strokeWidth={2} />
            ) : (
              <ShieldAlert aria-hidden="true" size={12} strokeWidth={2} />
            )}
            {status?.screenRecording ? "录屏权限已开启" : "缺少录屏权限"}
          </span>
          <span className="tailremote-pill" data-tone={status?.accessibility ? "ok" : "error"}>
            {status?.accessibility ? (
              <CheckCircle2 aria-hidden="true" size={12} strokeWidth={2} />
            ) : (
              <ShieldAlert aria-hidden="true" size={12} strokeWidth={2} />
            )}
            {status?.accessibility ? "辅助功能已开启" : "缺少辅助功能权限"}
          </span>
          <span className="tailremote-pill" data-tone="muted">
            {`活跃会话 ${status?.sessions.length ?? 0}`}
          </span>
          <span className="tailremote-pill" data-tone="muted">
            {`显示器 ${status?.displays.length ?? 0}`}
          </span>
        </div>
      ) : null}

      {status && status.actionsRequired.length > 0 ? (
        <ul id="tailremote-actions" className="tailremote-notice-list">
          {status.actionsRequired.map((item) => (
            <li key={item} className="tailremote-notice-item">
              {item}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="tailremote-grid">
        <TailRemoteQrCard
          shareUrl={status?.shareUrl ?? null}
          qr={status?.qr ?? null}
          isTailscale={isTailscaleUrl}
          onCopy={(url) => void copyShareUrl(url)}
        />

        <div className="tailremote-controls-col">
          <div className="tailremote-subcard">
            <div className="tailremote-subhead">
              <span className="tailremote-subtitle">
                <Wifi aria-hidden="true" size={14} strokeWidth={1.8} />
                局域网 / VPN 直连（Direct Network）
              </span>
              <span
                className="tailremote-pill"
                data-tone={status?.direct.enabled ? "ok" : "muted"}
              >
                {status?.direct.enabled ? `已开启 :${status.direct.port}` : "未开启"}
              </span>
            </div>
            <p className="tailremote-subdesc">
              同一 Wi-Fi、局域网或 WireGuard / ZeroTier / Headscale 内直接访问，无需 Tailscale 账号。
            </p>
            <div className="button-row wrap">
              <input
                id="tailremote-direct-port"
                className="text-input tailremote-port-input"
                type="number"
                min={1024}
                max={65535}
                value={directPort}
                aria-label="直连端口"
                onChange={(event) => setDirectPort(event.target.value)}
              />
              <button
                id="btn-tailremote-direct-toggle"
                type="button"
                className="btn small"
                disabled={busyNow || !installed}
                onClick={() => void toggleDirect(!(status?.direct.enabled ?? false))}
              >
                {status?.direct.enabled ? "关闭直连" : "开启直连"}
              </button>
              <button
                id="btn-tailremote-rotate-token"
                type="button"
                className="btn small ghost"
                disabled={busyNow || !installed || !status?.direct.enabled}
                onClick={() => void rotateDirectToken()}
              >
                轮换令牌
              </button>
            </div>
          </div>

          <div className="tailremote-subcard">
            <div className="tailremote-subhead">
              <span className="tailremote-subtitle">
                <Monitor aria-hidden="true" size={14} strokeWidth={1.8} />
                HiDPI 虚拟显示器
              </span>
              <span className="tailremote-pill" data-tone="muted">
                {`${status?.displays.length ?? 0} 块屏幕`}
              </span>
            </div>
            <p className="tailremote-subdesc">
              Mac 盒盖或无显示器时一键创建 1080p 2x HiDPI 虚拟屏，远程画面清晰锐利。
            </p>
            <div className="button-row wrap">
              <button
                id="btn-tailremote-display-add"
                type="button"
                className="btn small"
                disabled={busyNow || !running}
                onClick={() => void addVirtualDisplay()}
              >
                新建 1080p HiDPI 虚拟屏
              </button>
              {virtualDisplays.length > 0 ? (
                <button
                  id="btn-tailremote-display-remove"
                  type="button"
                  className="btn small ghost"
                  disabled={busyNow || !running}
                  onClick={() => void removeVirtualDisplay(virtualDisplays[0]?.id)}
                >
                  <Trash2 aria-hidden="true" size={12} strokeWidth={1.8} />
                  移除虚拟屏
                </button>
              ) : null}
            </div>
          </div>

          <div className="tailremote-subcard">
            <div className="tailremote-subhead">
              <span className="tailremote-subtitle">
                <Power aria-hidden="true" size={14} strokeWidth={1.8} />
                Wake-on-LAN 远程唤醒
              </span>
            </div>
            <div className="tailremote-wake-row">
              <input
                id="tailremote-wake-target"
                className="text-input"
                type="text"
                placeholder="输入 Tailnet 设备名或 MAC（如 studio-mac 或 AA:BB:CC:DD:EE:FF）"
                value={wakeTarget}
                onChange={(event) => setWakeTarget(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void wakePeer();
                }}
              />
              <button
                id="btn-tailremote-wake"
                type="button"
                className="btn small primary"
                disabled={busyNow}
                onClick={() => void wakePeer()}
              >
                发送唤醒包
              </button>
            </div>
          </div>
        </div>
      </div>

      <StatusLine id="tailremote-status" />
    </section>
  );
}
