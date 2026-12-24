import { useEffect, useState } from "react";
import { call, errorText } from "../ipc.ts";
import { hideWorkbenchBeforeOverlay } from "../domain/workbench-overlay-guard.ts";
import type { BilingualSummary } from "../../shared/bilingual.ts";

type Field = "title" | "body" | "tags" | "cards";
type Card = { title: string; caption: string };
type AuditEvent = { action: "adopted" | "created"; candidateId: string; workId: string; fromRevision: number; toRevision: number; modelAlias: string; usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number }; planDigest?: string; at: string };
type Candidate = {
  candidateId: string; createdAt: string; sourceDigest: string;
  payload: { title: string; body: string; tags: string[]; cards: Card[] };
  provenance: { runtime: "official-dsh"; modelAlias: string; usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } };
};
type Change =
  | { field: "title" | "body"; before: string; after: string }
  | { field: "tags"; before: string[]; after: string[] }
  | { field: "cards"; before: Array<Card & { id: string }>; after: Array<Card & { id: string }> };
type Confirmation = {
  actionId: string; kind: "candidate.adopt"; expiresAt: string;
  plan: { workId: string; expectedRevision: number; nextRevision: number; approvalAfter: "unapproved"; planDigest: string; changes: Change[] };
};
const ALL_FIELDS: Field[] = ["title", "body", "tags", "cards"];
const FIELD_LABEL: Record<Field, string> = { title: "标题", body: "正文", tags: "话题标签", cards: "四卡标题与文案" };

export function StructuredCandidateReview() {
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [works, setWorks] = useState<BilingualSummary[]>([]);
  const [candidateId, setCandidateId] = useState("");
  const [workId, setWorkId] = useState("");
  const [selection, setSelection] = useState<Record<Field, boolean>>({ title: true, body: true, tags: true, cards: true });
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [createConfirmation, setCreateConfirmation] = useState<{ actionId: string; kind: "candidate.create"; candidateId: string; workId: string; sourceDigest: string; expiresAt: string } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditError, setAuditError] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);
  const [repairArmed, setRepairArmed] = useState(false);

  async function refresh() {
    const [listed, docs] = await Promise.all([
      call<{ status: "listed"; candidates: Candidate[] }>("dsh:adopt-candidate", { op: "list" }),
      call<BilingualSummary[]>("studio:works", { op: "bilingual-list" }),
    ]);
    setCandidates(listed.candidates);
    setWorks(docs);
    setCandidateId(current => listed.candidates.some(row => row.candidateId === current) ? current : (listed.candidates[0]?.candidateId ?? ""));
    setWorkId(current => docs.some(row => row.id === current) ? current : (docs[0]?.id ?? ""));
    try {
      const audit = await call<{ status: "listed"; events: AuditEvent[] }>("dsh:adopt-candidate", { op: "audit-list" });
      setAuditEvents(audit.events); setAuditError("");
    } catch (error) { setAuditEvents([]); setAuditError(errorText(error)); }
  }
  useEffect(() => {
    if (!open) return;
    setMessage(""); setConfirmation(null); setBusy(true); setAuditEvents([]); setAuditError(""); setAuditLoading(true); setRepairArmed(false);
    void refresh().catch(error => setMessage(errorText(error))).finally(() => { setBusy(false); setAuditLoading(false); });
  }, [open]);

  const candidate = candidates.find(row => row.candidateId === candidateId);
  const work = works.find(row => row.id === workId);
  const usage = candidate?.provenance.usage;
  const usageText = usage
    ? `token 用量：输入 ${usage.inputTokens ?? "未报告"}（缓存命中 ${usage.cacheReadTokens ?? "未报告"}／缓存写入 ${usage.cacheWriteTokens ?? "未报告"}）／输出 ${usage.outputTokens ?? "未报告"}／总量 ${usage.totalTokens ?? "未报告"}`
    : "token 用量未报告（不从文本长度估算）";
  async function prepare() {
    if (!candidate || !work) return;
    setBusy(true); setMessage(""); setConfirmation(null);
    try {
      const result = await call<{ status: string; issues?: Array<{ message: string }>; confirmation?: Confirmation }>("dsh:adopt-candidate", {
        op: "prepare", candidateId: candidate.candidateId, workId: work.id, selection,
      });
      if (result.status === "confirmation_required" && result.confirmation) setConfirmation(result.confirmation);
      else setMessage(result.issues?.map(issue => issue.message).join("；") || "当前无法生成采纳确认，请重新选择。");
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }
  async function repairAudit() {
    setBusy(true); setMessage("");
    try {
      const result = await call<{ status: "checked"; backupKey: string | null }>("dsh:adopt-candidate", { op: "audit-reset" });
      setRepairArmed(false); setAuditError("");
      setMessage(result.backupKey ? `已备份损坏索引到 ${result.backupKey} 并重建空索引；旧审计只在备份中，未自动恢复。` : "当前没有需要修复的审计索引。");
      await refresh();
    } catch (error) { setMessage(errorText(error)); setRepairArmed(false); await refresh().catch(() => undefined); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (!confirmation) return;
    setBusy(true); setMessage("");
    try {
      const result = await call<{ status: string; revision: number }>("dsh:adopt-candidate", { op: "confirm", actionId: confirmation.actionId });
      setConfirmation(null); setMessage(`已采纳到作品草稿，当前修订 r${result.revision}，仍未批准，不会发布。`);
      await refresh();
    } catch (error) { setMessage(errorText(error)); setConfirmation(null); await refresh().catch(() => undefined); }
    finally { setBusy(false); }
  }
  async function prepareCreate() {
    if (!candidate) return;
    setBusy(true); setMessage(""); setConfirmation(null); setCreateConfirmation(null);
    try {
      const result = await call<{ status: string; confirmation?: NonNullable<typeof createConfirmation> }>("dsh:adopt-candidate", { op: "create-prepare", candidateId: candidate.candidateId });
      if (result.status === "confirmation_required" && result.confirmation) setCreateConfirmation(result.confirmation);
      else setMessage("当前无法从该候选新建草稿，请刷新后重试。");
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }
  async function confirmCreate() {
    if (!createConfirmation) return;
    setBusy(true); setMessage("");
    try {
      const result = await call<{ status: string; workId: string; revision: number }>("dsh:adopt-candidate", { op: "create-confirm", actionId: createConfirmation.actionId });
      setCreateConfirmation(null);
      setMessage(result.status === "existing" ? "该候选已新建过作品草稿，没有重复创建。" : `已新建未批准草稿，当前修订 r${result.revision}；图卡为可编辑占位版式，请配图校对后再批准。`);
      await refresh();
    } catch (error) { setMessage(errorText(error)); setCreateConfirmation(null); await refresh().catch(() => undefined); }
    finally { setBusy(false); }
  }

  return <>
    <button type="button" className="md-foot-link candidate-review-link" onClick={() => { hideWorkbenchBeforeOverlay(); setOpen(true); }}>审阅候选</button>
    {open ? <div className="candidate-review-backdrop" role="presentation" onClick={event => { if (event.target === event.currentTarget && !busy) setOpen(false); }}>
      <section className="candidate-review" role="dialog" aria-modal="true" aria-label="后台候选审阅">
        <header><h2>后台候选审阅</h2><button type="button" onClick={() => setOpen(false)} disabled={busy} aria-label="关闭候选审阅">关闭</button></header>
        {busy && !candidate ? <p>正在读取当前账号候选…</p> : null}
        {!candidates.length && !busy ? <p>当前账号还没有已完成的结构化后台候选。</p> : (
          <>
            <label>候选<select aria-label="选择后台候选" value={candidateId} onChange={event => { setCandidateId(event.target.value); setConfirmation(null); setCreateConfirmation(null); setMessage(""); }}>
              {candidates.map(row => <option key={row.candidateId} value={row.candidateId}>{row.payload.title} · {row.createdAt}</option>)}
            </select></label>
            {candidate ? <div className="candidate-copy">
              <p className="candidate-source">来源：{candidate.provenance.runtime} · 模型 {candidate.provenance.modelAlias} · {usageText} · 内容摘要 {candidate.sourceDigest.slice(0, 12)}…</p>
              <h3>{candidate.payload.title}</h3><p className="candidate-body">{candidate.payload.body}</p>
              <p>标签：{candidate.payload.tags.map(tag => `#${tag}`).join(" ")}</p>
              <ol>{candidate.payload.cards.map((card, index) => <li key={index}><strong>{card.title}</strong><span>{card.caption}</span></li>)}</ol>
            </div> : null}
            {candidate ? <div className="candidate-create"><button type="button" disabled={busy} onClick={() => void prepareCreate()}>从候选新建未批准草稿</button>
              {createConfirmation ? <div className="candidate-confirm"><h3>确认新建一份独立草稿</h3><p>将用该候选原文创建 r1 未批准作品；图卡使用明确标注的可编辑占位版式，X 为英文占位说明，不自动批准或发布。</p><button type="button" disabled={busy} onClick={() => void confirmCreate()}>确认新建作品草稿</button></div> : null}</div> : null}
            <label>目标作品<select aria-label="选择采纳目标作品" value={workId} onChange={event => { setWorkId(event.target.value); setConfirmation(null); setMessage(""); }}>
              {works.map(row => <option key={row.id} value={row.id}>{row.xhs.title} · r{row.xhs.revision} · {row.xhs.approval === "approved" ? "已批准" : "未批准"}</option>)}
            </select></label>
            {!works.length ? <p>还没有可采纳的本地作品。</p> : null}
            <fieldset><legend>只采纳所选字段；未选字段保持</legend>
              {ALL_FIELDS.map(field => <label key={field} className="candidate-field"><input type="checkbox" checked={selection[field]} onChange={event => { setSelection({ ...selection, [field]: event.target.checked }); setConfirmation(null); setMessage(""); }} />{FIELD_LABEL[field]}</label>)}
            </fieldset>
            <button type="button" disabled={busy || !candidate || !work || !ALL_FIELDS.some(field => selection[field])} onClick={() => void prepare()}>生成精确确认预览</button>
            {confirmation ? <div className="candidate-confirm">
              <h3>请核对完整采纳内容</h3>
              <p>目标：{work?.xhs.title}。保存后从 r{confirmation.plan.expectedRevision} 升至 r{confirmation.plan.nextRevision}，批准重置为未批准；不发布。</p>
              {confirmation.plan.changes.map(change => <section key={change.field}><h4>{FIELD_LABEL[change.field]}</h4>
                {change.field === "tags" ? <p>{change.before.map(tag => `#${tag}`).join(" ")} → {change.after.map(tag => `#${tag}`).join(" ")}</p>
                  : change.field === "cards" ? <ol>{change.after.map((card, index) => <li key={card.id}><p>原：{change.before[index]?.title}／{change.before[index]?.caption}</p><p>新：{card.title}／{card.caption}</p></li>)}</ol>
                    : <p className="candidate-diff">原：{change.before}<br />新：{change.after}</p>}
              </section>)}
              <button type="button" disabled={busy} onClick={() => void confirm()}>确认采纳到作品草稿</button>
            </div> : null}
          </>
        )}
        {message ? <p role="status" className="candidate-message">{message}</p> : null}
        <section className="candidate-audit" aria-label="当前账号采纳与新建审计">
          <h3>已保存来源审计（当前账号）</h3>
          {auditLoading ? <p>正在核对当前账号审计记录…</p> : auditError ? <><p role="alert">审计记录读取失败：{auditError}。候选审阅仍可使用。</p>
            {repairArmed ? <div><p>将原样备份损坏索引，再建立当前账号空索引；旧审计仅在备份中，不自动恢复。</p><button type="button" disabled={busy} onClick={() => void repairAudit()}>确认备份并重建空索引</button></div>
              : <button type="button" disabled={busy} onClick={() => setRepairArmed(true)}>备份并重建审计索引</button>}</>
            : auditEvents.length ? <ol>{auditEvents.map(event => <li key={`${event.action}-${event.workId}-${event.toRevision}`}>
              {event.action === "adopted" ? "采纳" : "新建"} · 候选 {event.candidateId.slice(0, 12)}… · 作品 {event.workId} · r{event.fromRevision} → r{event.toRevision} · 模型 {event.modelAlias} · {event.usage ? `精确用量 输入 ${event.usage.inputTokens ?? "未报告"}（缓存命中 ${event.usage.cacheReadTokens ?? "未报告"}／缓存写入 ${event.usage.cacheWriteTokens ?? "未报告"}）／输出 ${event.usage.outputTokens ?? "未报告"}／总量 ${event.usage.totalTokens ?? "未报告"}` : "精确用量未报告"} · {event.at}
            </li>)}</ol> : <p>当前账号尚无采纳或新建审计记录。</p>}
        </section>
      </section>
    </div> : null}
  </>;
}
