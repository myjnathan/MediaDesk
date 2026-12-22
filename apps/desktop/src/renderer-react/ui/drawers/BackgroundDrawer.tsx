import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { call, errorText } from "../../ipc.ts";
import { platformName } from "../../domain/platforms.ts";
import { DELEGATE_STATUS_LABELS, type DelegateRow } from "../../domain/tasks.ts";
import { useAppStore } from "../../state/app-store.ts";
import { Dialog } from "../Dialog.tsx";

export function BackgroundDrawer() {
  const setDrawer = useAppStore((state) => state.setDrawer);
  const popDrawer = useAppStore((state) => state.popDrawer);
  const setArea = useAppStore((state) => state.setArea);
  const account = useAppStore((state) => state.account);
  const [delegates, setDelegates] = useState<DelegateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const list = await call<DelegateRow[]>("schedule:local", { op: "delegate-list" });
        if (!live) return;
        setDelegates(Array.isArray(list) ? list : []);
      } catch (err) {
        if (live) setError(errorText(err));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [account?.currentId]);

  const active = delegates.filter((row) => row.status === "active").length;
  const paused = delegates.filter((row) => row.status === "paused").length;

  return (
    <Dialog title="后台运行与主动性" side onClose={() => setDrawer(null)} onEscape={popDrawer}>
      <button type="button" className="soft drawer-back" onClick={() => setDrawer("settings")}>
        <ArrowLeft size={14} aria-hidden="true" />
        返回设置
      </button>
      <div className="detail-block">
        <div className="detail-block-head">
          <strong>关闭主窗口 · 后台继续</strong>
        </div>
        <small>点击窗口关闭按钮只隐藏主窗口，后台委托与排期提醒继续运行，可从托盘重新打开。</small>
      </div>
      <div className="detail-block">
        <div className="detail-block-head">
          <strong>完全退出应用 · 立即停止</strong>
        </div>
        <small>从托盘或菜单选择退出会立即停止后台委托与定时提醒，不发起新的模型调用。</small>
      </div>
      <h3>后台委托状态</h3>
      <p className="muted-note small">
        当前身份：{account?.currentName ?? "默认账号"} · 运行中 {active} · 已暂停 {paused} · 共 {delegates.length} 个
      </p>
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      {loading ? <p className="muted-note">正在读取后台委托…</p> : null}
      {!loading && delegates.length === 0 ? (
        <p className="muted-note">暂无后台委托。可在任务页创建，仅准备本地候选，不自动发布。</p>
      ) : (
        delegates.map((row) => (
          <div className="list-row" key={row.id}>
            <span className="grow">
              <b>{row.draftId}</b>
              <small>
                {platformName(row.platform)} · {DELEGATE_STATUS_LABELS[row.status] ?? row.status}
                {row.candidateTitle ? ` · 候选：${row.candidateTitle}` : ""}
              </small>
            </span>
          </div>
        ))
      )}
      {error ? null : (
        <div className="detail-footer">
          <button
            type="button"
            className="soft"
            onClick={() => {
              setDrawer(null);
              setArea("tasks");
            }}
          >
            前往任务中心
          </button>
        </div>
      )}
    </Dialog>
  );
}
