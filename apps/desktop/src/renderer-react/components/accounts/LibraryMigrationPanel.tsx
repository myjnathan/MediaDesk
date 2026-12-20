import { useState, type FormEvent } from "react";
import { FolderInput, ShieldCheck } from "lucide-react";
import type { LibraryMigrationResult } from "../../../shared/library-migration.ts";
import { call, errorText } from "../../ipc.ts";

const STATUS_LABEL: Record<LibraryMigrationResult["status"], string> = {
  completed: "迁移完成",
  completed_with_failures: "迁移完成 · 有失败项",
  failed: "迁移失败",
};

export function LibraryMigrationPanel() {
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<LibraryMigrationResult | null>(null);

  async function migrate(event: FormEvent) {
    event.preventDefault();
    const target = source.trim();
    if (!target || busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const next = await call<LibraryMigrationResult>("library:migrate", { op: "migrate", source: target });
      setResult(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="library-migration-panel" className="md-migration">
      <h2>旧库副本迁移</h2>
      <p className="md-migration-lead">
        只读取旧版数据目录并复制到本应用的隔离副本目录，不改写源文件，也不写入正式作品库。
        空间不足或失败时会清理未完成副本并保留旧库，可修复后重试。
      </p>
      <form className="md-migration-form" onSubmit={(event) => void migrate(event)}>
        <label htmlFor="migration-source">旧库数据目录（包含「作品」文件夹，或「作品」文件夹本身）</label>
        <div>
          <input
            id="migration-source"
            aria-label="旧库数据目录"
            placeholder="例如：/Volumes/backup/MediaDesk"
            value={source}
            disabled={busy}
            onChange={(event) => setSource(event.target.value)}
          />
          <button type="submit" disabled={busy || !source.trim()}>
            <FolderInput aria-hidden="true" size={14} strokeWidth={1.8} />
            {busy ? "正在复制并核对…" : "迁移旧库副本"}
          </button>
        </div>
      </form>
      {error ? <p className="md-migration-error" role="alert">{error}</p> : null}
      {result ? (
        <div
          className="md-migration-result"
          data-migration-status={result.status}
          role={result.status === "failed" ? "alert" : "status"}
        >
          <header>
            <strong>{STATUS_LABEL[result.status]}</strong>
            <small>{result.message}</small>
          </header>
          <div className="md-migration-summary">
            <span data-migration-summary="works">作品 <strong>{result.summary.works}</strong></span>
            <span data-migration-summary="versions">版本 <strong>{result.summary.versions}</strong></span>
            <span data-migration-summary="attachments">附件 <strong>{result.summary.attachments}</strong></span>
            <span data-migration-summary="failures">失败项 <strong>{result.summary.failures}</strong></span>
          </div>
          <dl className="md-migration-paths">
            <dt>旧库</dt>
            <dd>{result.source}</dd>
            <dt>副本位置</dt>
            <dd>{result.destination ?? "未生成（失败副本已清理）"}</dd>
            <dt>核对报告</dt>
            <dd>{result.reportPath ?? "未写入"}</dd>
            <dt>原件状态</dt>
            <dd>{result.sourceUntouched ? "旧库未被修改" : "旧库在迁移期间发生变化，已停止覆盖"}</dd>
          </dl>
          {result.works.length > 0 ? (
            <ul className="md-migration-works">
              {result.works.map((work) => (
                <li key={work.id} data-migration-work-id={work.id}>
                  <details>
                    <summary>
                      <strong>{work.title}</strong> · 版本 {work.id} · {work.files.length} 个附件摘要
                    </summary>
                    <p>版本标识：{work.version}</p>
                    <ul>
                      {work.files.map((file) => (
                        <li key={file.path}>
                          <code>{file.path}</code> · {file.bytes} B · <code>{file.sha256}</code>
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ul>
          ) : null}
          {result.failures.length > 0 ? (
            <ul className="md-migration-failures">
              {result.failures.map((failure, index) => (
                <li key={failure.item + index} data-migration-failure>
                  <strong>{failure.item}</strong>：{failure.reason}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="md-migration-note">
            <ShieldCheck aria-hidden="true" size={14} strokeWidth={1.8} />
            {result.destination
              ? "副本与报告已保存到隔离目录，可逐项核对作品、版本与附件摘要。"
              : result.recoverable
                ? "失败记录已保留，旧库保持原样，可修复后使用同一路径重试。"
                : "未生成副本。"}
          </p>
        </div>
      ) : null}
    </section>
  );
}
