import { useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import type { LibraryMigrationResult } from "../../../shared/library-migration.ts";
import { call, errorText } from "../../ipc.ts";
import { useAppStore } from "../../state/app-store.ts";
import { Dialog } from "../Dialog.tsx";

const STATUS_TEXT: Record<LibraryMigrationResult["status"], string> = {
  completed: "迁移完成",
  completed_with_failures: "部分完成（有失败项）",
  failed: "迁移失败",
};

export function MigrationDrawer() {
  const setDrawer = useAppStore((state) => state.setDrawer);
  const showToast = useAppStore((state) => state.showToast);
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<LibraryMigrationResult | null>(null);

  async function migrate() {
    const path = source.trim();
    if (!path) {
      setError("请填写旧库数据目录。");
      return;
    }
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const migrated = await call<LibraryMigrationResult>("library:migrate", {
        op: "migrate",
        source: path,
      });
      setResult(migrated);
      showToast(migrated.message || "迁移已结束。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="资料迁移" side onClose={() => setDrawer(null)}>
      <button type="button" className="soft drawer-back" onClick={() => setDrawer("settings")}>
        <ArrowLeft size={14} aria-hidden="true" />
        返回设置
      </button>
      <p className="muted-note">
        从旧版数据目录只读复制作品与附件到新的迁移副本，并生成迁移报告。旧库不会被修改；失败项会单独列出，可在修复后重试。
      </p>
      <label className="field">
        旧库数据目录
        <input
          value={source}
          maxLength={500}
          placeholder="/Users/you/MediaDesk-old"
          onChange={(event) => setSource(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void migrate();
            }
          }}
        />
      </label>
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      <div className="actions">
        <button type="button" className="primary" disabled={busy || !source.trim()} onClick={() => void migrate()}>
          <Download size={14} aria-hidden="true" />
          {busy ? "正在迁移…" : "开始迁移"}
        </button>
      </div>
      {result ? (
        <div className="detail-block" data-migration-status={result.status}>
          <div className="detail-block-head">
            <strong>{STATUS_TEXT[result.status] ?? result.status}</strong>
            <span className={result.failures.length > 0 ? "badge" : "badge ok"}>
              批次 {result.batchId}
            </span>
          </div>
          <small>{result.message}</small>
          <small>
            作品 {result.summary.works} · 版本 {result.summary.versions} · 附件 {result.summary.attachments} ·
            失败 {result.summary.failures}
          </small>
          {result.destination ? <small>迁移副本：{result.destination}</small> : null}
          {result.reportPath ? <small>迁移报告：{result.reportPath}</small> : null}
          <small>{result.sourceUntouched ? "旧库未被修改。" : "旧库状态请人工核对。"}</small>
          {result.works.length > 0 ? (
            <>
              <h3>已迁移作品</h3>
              {result.works.map((work) => (
                <div className="list-row" key={work.id}>
                  <span className="grow">
                    <b>{work.title}</b>
                    <small>
                      {work.id} · v{work.version} · {work.files.length} 个文件
                    </small>
                  </span>
                </div>
              ))}
            </>
          ) : null}
          {result.failures.length > 0 ? (
            <>
              <h3>失败项</h3>
              {result.failures.map((failure, index) => (
                <div className="list-row" key={`${failure.item}-${index}`}>
                  <span className="grow">
                    <b>{failure.item}</b>
                    <small>{failure.reason}</small>
                  </span>
                </div>
              ))}
            </>
          ) : null}
        </div>
      ) : null}
    </Dialog>
  );
}
