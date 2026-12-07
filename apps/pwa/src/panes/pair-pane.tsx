import { useRef, useState, type FormEvent } from "react";
import { usePwaStore } from "../store.ts";
import { startQrScan, type QrScanHandle } from "../pairing.ts";

export function PairPane() {
  const pair = usePwaStore((state) => state.pair);
  const pairStatus = usePwaStore((state) => state.pairStatus);
  const [uri, setUri] = useState("");
  const [token, setToken] = useState("");
  const [code, setCode] = useState("");
  const [scanStatus, setScanStatus] = useState("");
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scanRef = useRef<QrScanHandle | null>(null);

  const stopScan = (): void => {
    scanRef.current?.stop();
    scanRef.current = null;
    setScanning(false);
  };

  const startScan = async (): Promise<void> => {
    const video = videoRef.current;
    if (!video) return;
    setScanStatus("正在打开相机…");
    const handle = await startQrScan(
      video,
      (value) => {
        setUri(value);
        setScanStatus("已读取二维码，请输入桌面端显示的 6 位配对码");
        setScanning(false);
      },
      (failure) => {
        setScanStatus(
          failure === "camera_unsupported"
            ? "当前环境不支持相机扫码，请手动粘贴配对信息"
            : "相机不可用或未授权，请手动粘贴配对信息",
        );
        setScanning(false);
      },
    );
    if (handle) {
      scanRef.current = handle;
      setScanning(true);
      setScanStatus("请将桌面端的配对二维码放入取景框");
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    stopScan();
    await pair({ uri, token, code });
  };

  return (
    <section id="pwa-pair-view" className="pwa-pair">
      <div className="pwa-section-head">
        <h2>连接桌面端</h2>
        <p>在桌面「账号 → iPhone 伴侣」生成二维码与 6 位配对码。</p>
      </div>

      <form className="pwa-form" onSubmit={(event) => void submit(event)}>
        <label className="pwa-field">
          <span>配对链接（扫码可自动填入）</span>
          <input
            id="pwa-pair-uri"
            type="text"
            inputMode="url"
            autoComplete="off"
            placeholder="mediadesk://pair?v=1&..."
            value={uri}
            onChange={(event) => setUri(event.target.value)}
          />
        </label>
        <label className="pwa-field">
          <span>配对令牌</span>
          <input
            id="pwa-pair-token"
            type="text"
            autoComplete="off"
            placeholder="md_..."
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
        </label>
        <label className="pwa-field">
          <span>6 位配对码</span>
          <input
            id="pwa-pair-code"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            autoComplete="one-time-code"
            placeholder="000000"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
          />
        </label>

        <div className="pwa-actions">
          <button
            id="pwa-scan-start"
            type="button"
            className="pwa-btn pwa-btn-ghost"
            onClick={() => void startScan()}
          >
            相机扫码
          </button>
          <button id="pwa-pair-submit" type="submit" className="pwa-btn pwa-btn-primary">
            完成配对
          </button>
        </div>
        <video
          ref={videoRef}
          id="pwa-scan-video"
          className="pwa-scan-video"
          hidden={!scanning}
          playsInline
          muted
        />
        {scanStatus.length > 0 ? <p className="pwa-hint">{scanStatus}</p> : null}
        {pairStatus.length > 0 ? (
          <p id="pwa-pair-status" className="pwa-status" role="status">
            {pairStatus}
          </p>
        ) : null}
      </form>
    </section>
  );
}
