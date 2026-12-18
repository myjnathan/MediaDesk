import { Copy, QrCode } from "lucide-react";
import type { TailRemoteQrView } from "../../../shared/ipc-contract.ts";

interface TailRemoteQrCardProps {
  shareUrl: string | null;
  qr: TailRemoteQrView | null;
  isTailscale: boolean;
  onCopy(url: string): void;
}

export function TailRemoteQrCard({ shareUrl, qr, isTailscale, onCopy }: TailRemoteQrCardProps) {
  if (!shareUrl || !qr) {
    return (
      <div id="tailremote-qr-empty" className="tailremote-qr-card tailremote-qr-empty">
        <QrCode aria-hidden="true" size={28} strokeWidth={1.6} />
        <p className="tailremote-qr-placeholder">
          启动 TailRemote 并连接 Tailscale 或开启局域网直连后，此处将自动生成手机/平板扫码连接二维码。
        </p>
      </div>
    );
  }

  const quiet = 2;
  const viewSize = qr.size + quiet * 2;
  const cells: { x: number; y: number }[] = [];
  for (let row = 0; row < qr.size; row += 1) {
    for (let col = 0; col < qr.size; col += 1) {
      if (qr.cells[row * qr.size + col] === 1) {
        cells.push({ x: col + quiet, y: row + quiet });
      }
    }
  }

  return (
    <div id="tailremote-qr-card" className="tailremote-qr-card">
      <div className="tailremote-qr-head">
        <strong>浏览器扫码即连（免装客户端）</strong>
        <span className="tailremote-pill" data-tone="ok">
          {isTailscale ? "Tailscale HTTPS" : "局域网 / VPN 直连"}
        </span>
      </div>

      <div className="tailremote-qr-frame">
        <svg
          className="tailremote-qr-svg"
          viewBox={`0 0 ${viewSize} ${viewSize}`}
          role="img"
          aria-label="TailRemote 远程连接二维码"
        >
          <rect className="tailremote-qr-bg" x={0} y={0} width={viewSize} height={viewSize} />
          {cells.map((cell) => (
            <rect
              key={`${cell.x}-${cell.y}`}
              className="tailremote-qr-cell"
              x={cell.x}
              y={cell.y}
              width={1}
              height={1}
            />
          ))}
        </svg>
      </div>

      <div className="tailremote-url-row">
        <code id="tailremote-share-url" className="tailremote-url-code">
          {shareUrl}
        </code>
        <button
          id="btn-tailremote-copy-url"
          type="button"
          className="btn small"
          onClick={() => onCopy(shareUrl)}
        >
          <Copy aria-hidden="true" size={12} strokeWidth={2} />
          复制链接
        </button>
      </div>
    </div>
  );
}
