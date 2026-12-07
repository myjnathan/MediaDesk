import { useEffect, useState } from "react";
import {
  COMPANION_MODE_OPTIONS,
  type CompanionMode,
  type CompanionPairingOfferView,
} from "../../../shared/ipc-contract.ts";
import { useCompanionStore } from "../../stores/companion-store.ts";
import { StatusLine } from "../StatusLine.tsx";

function secondsLeft(expiresAt: string | null | undefined): number {
  if (!expiresAt) return 0;
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));
}

function useCountdown(expiresAt: string | null | undefined): number {
  const [remaining, setRemaining] = useState(() => secondsLeft(expiresAt));
  useEffect(() => {
    setRemaining(secondsLeft(expiresAt));
    if (!expiresAt) return;
    const timer = setInterval(() => setRemaining(secondsLeft(expiresAt)), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  return remaining;
}

function qrPath(offer: CompanionPairingOfferView): string {
  const { size, cells } = offer.qr;
  let path = "";
  for (let index = 0; index < cells.length; index++) {
    if (cells[index] !== 1) continue;
    const x = index % size;
    const y = Math.floor(index / size);
    path += `M${x} ${y}h1v1h-1z`;
  }
  return path;
}

export function CompanionSection() {
  const status = useCompanionStore((state) => state.status);
  const offer = useCompanionStore((state) => state.offer);
  const modeDraft = useCompanionStore((state) => state.modeDraft);
  const portDraft = useCompanionStore((state) => state.portDraft);
  const loading = useCompanionStore((state) => state.loading);
  const loadStatus = useCompanionStore((state) => state.loadStatus);
  const setModeDraft = useCompanionStore((state) => state.setModeDraft);
  const setPortDraft = useCompanionStore((state) => state.setPortDraft);
  const apply = useCompanionStore((state) => state.apply);
  const createOffer = useCompanionStore((state) => state.createOffer);
  const cancelOffer = useCompanionStore((state) => state.cancelOffer);
  const revokeDevice = useCompanionStore((state) => state.revokeDevice);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const remaining = useCountdown(offer?.expiresAt);
  const running = status?.running === true;
  const hint = COMPANION_MODE_OPTIONS.find((option) => option.value === modeDraft)?.hint ?? "";

  return (
    <details className="settings-disclosure companion-section">
      <summary>iPhone 伴侣（Tailscale / 局域网配对）</summary>

      <div className="stack-form companion-controls">
        <label htmlFor="companion-mode">绑定模式</label>
        <select
          id="companion-mode"
          className="select"
          value={modeDraft}
          onChange={(event) => setModeDraft(event.target.value as CompanionMode)}
        >
          {COMPANION_MODE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <label htmlFor="companion-port">端口</label>
        <input
          id="companion-port"
          className="text-input"
          type="text"
          inputMode="numeric"
          placeholder="默认 47825，0 为随机"
          value={portDraft}
          onChange={(event) => setPortDraft(event.target.value)}
        />
        <div className="inline-controls">
          <button
            id="btn-companion-apply"
            type="button"
            className="btn primary"
            disabled={loading}
            onClick={() => void apply()}
          >
            应用
          </button>
          <button id="btn-companion-refresh" type="button" className="btn" onClick={() => void loadStatus()}>
            刷新
          </button>
        </div>
      </div>
      <p className="companion-hint">{hint} 服务绝不会绑定 0.0.0.0。</p>
      <StatusLine id="companion-status" className="status-line" />

      <div id="companion-runtime" className="companion-runtime" data-running={running ? "true" : "false"}>
        <span>{running ? "运行中" : "未运行"}</span>
        {status?.baseUrl ? <code id="companion-base-url">{status.baseUrl}</code> : null}
        {status?.mode === "tailscale" && status.tailscaleHost ? (
          <span className="companion-address">Tailscale：{status.tailscaleHost}</span>
        ) : null}
        {status?.mode === "lan" && status.lanHost ? (
          <span className="companion-address">局域网：{status.lanHost}</span>
        ) : null}
      </div>

      <div className="section-head">
        <button
          id="btn-companion-pair"
          type="button"
          className="btn primary"
          disabled={!running}
          onClick={() => void createOffer()}
        >
          生成配对码
        </button>
        <button
          id="btn-companion-cancel-pair"
          type="button"
          className="btn"
          disabled={!offer}
          onClick={() => void cancelOffer()}
        >
          取消配对
        </button>
      </div>

      {offer ? (
        <div id="companion-offer" className="companion-offer">
          <div className="companion-offer-main">
            <div>
              <p className="companion-hint">请在 iPhone 上输入以下 6 位配对码：</p>
              <p id="companion-code" className="companion-code">
                {offer.code}
              </p>
              <p id="companion-countdown" className="companion-hint">
                {remaining > 0 ? `剩余 ${remaining} 秒` : "配对码已过期，请重新生成。"}
              </p>
              <p className="companion-hint">二维码内含一次性配对令牌，仅可使用一次。</p>
              <code id="companion-uri" className="companion-uri">
                {offer.uri}
              </code>
            </div>
            <svg
              id="companion-qr"
              className="companion-qr"
              viewBox={`0 0 ${offer.qr.size} ${offer.qr.size}`}
              role="img"
              aria-label="伴侣配对二维码"
            >
              <rect
                className="companion-qr-light"
                x="0"
                y="0"
                width={offer.qr.size}
                height={offer.qr.size}
              />
              <path className="companion-qr-dark" d={qrPath(offer)} shapeRendering="crispEdges" />
            </svg>
          </div>
        </div>
      ) : null}

      <h4 className="companion-devices-title">已配对设备</h4>
      <ul id="companion-devices" className="key-list">
        {(status?.devices ?? []).length === 0 ? (
          <li className="key-empty">尚无已配对设备。</li>
        ) : (
          (status?.devices ?? []).map((device) => (
            <li key={device.id} className="key-item companion-device" data-device-id={device.id}>
              <span className="key-masked">{device.name}</span>
              <span className="companion-device-meta">{device.maskedToken}</span>
              <span className={`key-state ${device.revoked ? "revoked" : "active"}`}>
                {device.revoked ? "已撤销" : "有效"}
              </span>
              <button
                type="button"
                className="btn small"
                data-device-id={device.id}
                disabled={device.revoked}
                onClick={() => void revokeDevice(device.id)}
              >
                撤销
              </button>
            </li>
          ))
        )}
      </ul>
    </details>
  );
}
