// Expanded 360° Motion Studio stage shell. MUSE-005 grows the state graph and
// choreography deck inside this surface; the figurine canvas itself is the same
// persistent scene, it only moves and scales.

import { Orbit, X } from "lucide-react";

export interface MuseStudioShellProps {
  onClose(): void;
}

export function MuseStudioShell({ onClose }: MuseStudioShellProps) {
  return (
    <div className="muse-studio-shell" data-muse-studio>
      <div className="muse-studio-head">
        <span className="muse-studio-mark">
          <Orbit size={16} strokeWidth={1.8} aria-hidden="true" />
        </span>
        <div>
          <h3>Motion Studio</h3>
          <p>拖拽手办可 360° 环绕，松手后弹簧归位。</p>
        </div>
        <button
          type="button"
          className="btn small"
          data-muse-studio-close
          aria-label="关闭 Motion Studio"
          onClick={onClose}
        >
          <X size={14} strokeWidth={1.8} aria-hidden="true" />
          关闭
        </button>
      </div>
    </div>
  );
}
