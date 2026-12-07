import { create } from "zustand";
import {
  THREAD_LIMIT_BOUNDS,
  X_THREAD_DEFAULT_LIMIT,
  composeThreadPlan,
  joinThreadPosts,
  type StudioThreadPlanResponse,
  type ThreadPlan,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface ThreadComposerState {
  open: boolean;
  draftId: string | null;
  limit: number;
  numbering: boolean;
  source: string;
  plan: ThreadPlan | null;
  loading: boolean;
  openPanel(text: string, draftId?: string | null): void;
  close(): void;
  setLimit(value: number): void;
  setNumbering(value: boolean): void;
  resplit(): Promise<void>;
  editBody(index: number, body: string): void;
  move(from: number, to: number): void;
  merge(index: number): void;
  splitPost(index: number, offset: number): void;
  copyThread(): Promise<void>;
}

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("thread-status", text, tone);
}

function clampLimit(value: number): number {
  if (!Number.isFinite(value)) return X_THREAD_DEFAULT_LIMIT;
  return Math.min(THREAD_LIMIT_BOUNDS.max, Math.max(THREAD_LIMIT_BOUNDS.min, Math.round(value)));
}

// Local recomposition keeps numbering, weighted counts and remaining budget
// consistent after an edit / merge / split / reorder without another IPC round
// trip; the splitter is pure, so the result matches a fresh server split.
function recompose(state: ThreadComposerState, bodies: readonly string[]): ThreadPlan {
  return composeThreadPlan(bodies, { limit: state.limit, numbering: state.numbering });
}

export const useThreadStore = create<ThreadComposerState>((set, get) => ({
  open: false,
  draftId: null,
  limit: X_THREAD_DEFAULT_LIMIT,
  numbering: false,
  source: "",
  plan: null,
  loading: false,

  openPanel(text, draftId) {
    if (text.trim().length === 0) {
      setStatus("请先在草稿中选择要拆分的正文。", "error");
      return;
    }
    set({ open: true, draftId: draftId ?? null, source: text, plan: null });
    void get().resplit();
  },

  close() {
    set({ open: false, source: "", plan: null, draftId: null });
  },

  setLimit(value) {
    set({ limit: clampLimit(value) });
    void get().resplit();
  },

  setNumbering(value) {
    set({ numbering: value });
    void get().resplit();
  },

  async resplit() {
    const state = get();
    if (state.source.trim().length === 0) return;
    set({ loading: true });
    try {
      const plan = await call<StudioThreadPlanResponse>("studio:thread-plan", {
        markdown: state.source,
        limit: state.limit,
        numbering: state.numbering,
      });
      set({ plan, loading: false });
      setStatus(`已拆分为 ${plan.postCount} 条串推。`, "ok");
    } catch (error) {
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  editBody(index, body) {
    const plan = get().plan;
    if (!plan || index < 0 || index >= plan.posts.length) return;
    const bodies = plan.posts.map((post) => post.body);
    bodies[index] = body;
    set({ plan: recompose(get(), bodies) });
  },

  move(from, to) {
    const plan = get().plan;
    if (!plan) return;
    if (from === to || from < 0 || to < 0 || from >= plan.posts.length || to >= plan.posts.length) {
      return;
    }
    const bodies = plan.posts.map((post) => post.body);
    const [moved] = bodies.splice(from, 1);
    if (moved === undefined) return;
    bodies.splice(to, 0, moved);
    set({ plan: recompose(get(), bodies) });
  },

  merge(index) {
    const plan = get().plan;
    if (!plan) return;
    const current = plan.posts[index];
    const next = plan.posts[index + 1];
    if (!current || !next) return;
    const bodies = plan.posts.map((post) => post.body);
    bodies.splice(index, 2, `${current.body}\n\n${next.body}`);
    set({ plan: recompose(get(), bodies) });
  },

  splitPost(index, offset) {
    const plan = get().plan;
    if (!plan) return;
    const post = plan.posts[index];
    if (!post) return;
    const at = Math.round(offset);
    if (at <= 0 || at >= post.body.length) return;
    const bodies = plan.posts.map((item) => item.body);
    bodies.splice(index, 1, post.body.slice(0, at), post.body.slice(at));
    set({ plan: recompose(get(), bodies) });
  },

  async copyThread() {
    const plan = get().plan;
    if (!plan || plan.posts.length === 0) {
      setStatus("请先拆分串推。", "error");
      return;
    }
    try {
      await navigator.clipboard.writeText(joinThreadPosts(plan));
      setStatus("已复制整条串推。", "ok");
    } catch {
      setStatus("复制失败，请手动选择复制。", "error");
    }
  },
}));
