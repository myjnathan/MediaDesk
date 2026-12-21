import { useEffect, useRef, useState, type RefObject } from "react";
import { errorText } from "../ipc.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import { planProduction } from "../../shared/production-plan.ts";
import { wantsReel } from "../../shared/story-intent.ts";
import {
  body, clearPending, current, draw, missing, pending, sample,
  saveStory, work,
  type Story, type StoryAttachment,
} from "./art.ts";
import { pageLocked } from "./story-locks.ts";
import { loadClip, makeVideoClip, wantsMp4, type ClipData } from "./story-video.ts";
import { createStoryCommands, type StoryCommands } from "./story-commands.ts";

export interface StoryEngineDeps {
  active: boolean;
  web: boolean;
  reset: number;
  working: (busy: boolean) => void;
}

export interface StoryEngine extends StoryCommands {
  story: Story;
  images: string[];
  index: number;
  select(index: number): void;
  busy: string;
  phase: string;
  error: string;
  setError(message: string): void;
  status(message: string): void;
  goal: string;
  setGoal(value: string): void;
  edit: boolean;
  setEdit(value: boolean): void;
  attachment?: StoryAttachment;
  setAttachment(value: StoryAttachment | undefined): void;
  resumeGoal: string;
  attempt: string;
  initialized: boolean;
  hasWork: boolean;
  need: number;
  title: string;
  copy: string;
  detail: { title: string; caption: string };
  setDetail(next: { title: string; caption: string }): void;
  playing: boolean;
  setPlaying(value: boolean): void;
  clipData?: ClipData;
  reveal?: string;
  savedId: RefObject<string | undefined>;
  savedAt: string;
  delivery: boolean;
  showDelivery(show: boolean): void;
  message: string;
  locked: boolean;
  player: RefObject<HTMLVideoElement | null>;
  input: RefObject<HTMLInputElement | null>;
  restoreVideo(voice: boolean): Promise<void>;
}

export function useStoryEngine({ active, web, reset, working }: StoryEngineDeps): StoryEngine {
  const [initialized, init] = useState(false);
  const [playing, play] = useState(false);
  const [attempt, setAttempt] = useState("");
  const [resumeGoal, offer] = useState("");
  const previousReset = useRef(reset);
  const [story, setStory] = useState<Story>(() => sample(0));
  const [images, setImages] = useState<string[]>([]);
  const [index, select] = useState(0);
  const [busy, setBusy] = useState("");
  const [phase, setPhase] = useState("");
  useEffect(() => {
    if (busy !== "正在生成图文…" && !busy.includes("双语")) return;
    let live = true;
    const timer = setInterval(
      () => void work<string>("story-progress").then((value) => { if (live) setPhase(value); }).catch(() => { if (live) setPhase(""); }),
      500,
    );
    return () => { live = false; clearInterval(timer); setPhase(""); };
  }, [busy]);
  const [error, setError] = useState("");
  const [note, status] = useState("");
  const [goal, setGoal] = useState("");
  const [edit, setEdit] = useState(false);
  useEffect(() => working(Boolean(busy) || edit), [working, busy, edit]);
  const player = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (!active || web) player.current?.pause(); }, [active, web]);
  const [clipData, setVideo] = useState<ClipData>();
  const video = clipData?.url;
  const [attachment, attach] = useState<StoryAttachment>();
  const accountKey = useCreatorAccountStore((state) => state.account?.currentId ?? "default");
  const accountRef = useRef(accountKey);
  const input = useRef<HTMLInputElement>(null);
  const loading = useRef(false);
  const stops = useRef(0);
  const need = missing(story);
  const title = story.pages[0].title;
  const [detail, setDetail] = useState({ title: "", caption: "" });
  const reveal = story.saved;
  const savedId = useRef(reveal);
  savedId.current = reveal;
  const [delivery, showDelivery] = useState(false);
  useEffect(() => showDelivery(false), [reveal, edit, reset]);
  useEffect(() => {
    const add = (event: Event) => {
      if (loading.current || edit) {
        setError("请在当前创作或改稿结束后再添加文稿。");
        return;
      }
      const detail = (event as CustomEvent<StoryAttachment>).detail;
      if (!detail || typeof detail !== "object") return;
      const accountId = useCreatorAccountStore.getState().account?.currentId ?? null;
      if (detail.accountId !== undefined && detail.accountId !== accountId) return;
      attach({ ...detail, accountId });
    };
    window.addEventListener("story-attach", add);
    return () => window.removeEventListener("story-attach", add);
  }, [edit]);
  useEffect(() => {
    if (accountRef.current === accountKey) return;
    accountRef.current = accountKey;
    attach(undefined);
  }, [accountKey]);
  useEffect(() => {
    const detach = (event: Event) => {
      const folderId = (event as CustomEvent<{ folderId?: string }>).detail?.folderId;
      if (typeof folderId !== "string" || !folderId) return;
      attach((value) => (value && (value.folderId === folderId || value.folderIds?.includes(folderId)) ? undefined : value));
    };
    window.addEventListener("story-detach", detach);
    return () => window.removeEventListener("story-detach", detach);
  }, []);
  function setAttachment(value?: StoryAttachment) {
    if (!value) {
      attach(undefined);
      return;
    }
    const accountId = useCreatorAccountStore.getState().account?.currentId ?? null;
    if (value.accountId !== undefined && value.accountId !== accountId) return;
    attach({ ...value, accountId });
  }
  useEffect(() => () => { if (video) URL.revokeObjectURL(video); }, [video]);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const interrupted = await pending();
        if (live && interrupted) offer(interrupted);
        const cached = await current();
        if (cached) {
          const id = cached.saved;
          const drawn = id
            ? await Promise.all(cached.pages.map(async (_, page) => (await work<{ image: string }>("read", { id, page })).image)).catch(() => draw(cached))
            : await draw(cached);
          if (id && (wantsReel(cached.goal) || wantsMp4(cached.goal))) {
            try {
              const restored = await loadClip(id, wantsMp4(cached.goal), planProduction(cached.goal).format === "voice");
              if (live) setVideo(restored);
              else URL.revokeObjectURL(restored.url);
            } catch {
              if (live) setError(wantsMp4(cached.goal) ? "图文已恢复，点击「导出 MP4」即可重试，无需重新创作。" : "短片读取失败，请在作品库检查或重新转视频。");
            }
          }
          if (live) {
            setStory(cached);
            setImages(drawn);
            status(missing(cached) ? "进度已保存。照片只在本机处理。" : "已恢复上次创作。");
          }
        }
      } catch {
        if (live) setError("无法恢复上次创作。已保存的成品仍可从作品库打开。");
      } finally {
        if (live) init(true);
      }
    })();
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (reset === previousReset.current || !initialized) return;
    previousReset.current = reset;
    if ((goal.trim() || attachment || resumeGoal || missing(story)) && !window.confirm("开始新创作会清空未发送的输入和未完成的草稿，继续吗？")) return;
    attach(undefined); setImages([]); setStory(sample(0)); setVideo(undefined); setGoal(""); setError(""); status(""); setAttempt(""); setEdit(false); select(0);
    offer(""); void clearPending().catch((e) => setError(errorText(e)));
    void current(null).catch((e) => setError(errorText(e)));
    document.querySelector<HTMLTextAreaElement>("#chat-form textarea")?.focus();
  }, [reset, initialized, story, goal, attachment, resumeGoal]);
  async function task(label: string, job: () => Promise<unknown>) {
    if (loading.current) return;
    loading.current = true; setBusy(label); setError("");
    try { await job(); } catch (e) { setError(errorText(e)); } finally { loading.current = false; setBusy(""); }
  }
  async function commit(next: Story, page = 0, checkpoint = false) {
    const drawn = await draw(next, checkpoint ? (i) => setBusy("正在绘制第 " + i + " / 4 页…") : undefined);
    if (missing(next)) {
      await current(next); setStory(next); setVideo(undefined); play(false); setImages(drawn); select(page);
      status("进度已保存。照片只在本机处理。"); return;
    }
    const mp4 = wantsMp4(next.goal);
    const clip = !mp4 && wantsReel(next.goal) ? await makeVideoClip(drawn, setBusy) : undefined;
    try {
      setBusy("正在校验并保存作品…");
      const saved = await saveStory(next, drawn, clip?.bytes);
      const done = { ...next, saved };
      setStory(done); setImages(drawn); select(page); setVideo(clip); play(!!clip);
      await current(done).catch(() => setError("成品已入库，但未能记录当前页面。"));
      if (mp4) {
        const plan = planProduction(next.goal), voice = plan.format === "voice";
        setBusy(voice ? "正在逐页配音、对齐字幕并检查音视频…" : "正在本机编码并逐帧检查 MP4…");
        try {
          const { version } = await work<{ version: string }>("prepare", { id: saved, format: plan.format });
          setVideo(await loadClip(saved, true, voice)); play(true);
          const result = plan.edit ? await work<string>("edit-jy", { id: saved, format: plan.format, version }) : voice ? "中文配音视频、旁白和字幕已入库。" : "MP4 和字幕已入库。";
          status(result + (plan.draft ? " 核对预览后点击「存小红书草稿」。" : " 尚未上传。"));
        } catch (e) { setError("图文已入库。" + errorText(e)); }
        return;
      }
      status(clip ? "图文和无声短片已保存至作品库。" : "四张图和正文已保存到作品库，已逐张回读。");
    } catch (e) { if (clip) URL.revokeObjectURL(clip.url); throw e; }
  }
  const savedAt = reveal && /^\d{13}-/.test(reveal)
    ? new Date(Number(reveal.slice(0, 13))).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "作品库";
  const copy = body(story);
  const hasWork = images.length > 0 && !attempt;
  const commands = createStoryCommands({
    story, images, index, goal, edit, busy, attachment, resumeGoal, initialized, clipData,
    detail, need, hasWork, reveal, loading, stops,
    setStory, setVideo, setBusy, setError, setGoal, setEdit, setAttempt,
    setDetail, play, attach, offer, status, task, commit,
  });
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (web || !active || !hasWork || e.isComposing) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!e.repeat) commands.save(); }
      if (e.key === "Escape" && edit && !busy) { setEdit(false); setError(""); }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });
  async function restoreVideo(voice: boolean) {
    if (!reveal) return;
    const restored = await loadClip(reveal, true, voice);
    if (savedId.current !== reveal) { URL.revokeObjectURL(restored.url); return; }
    setVideo(restored); play(true); setError(""); status("MP4 和字幕已就绪。");
  }
  const message = phase || busy || error || (need && note === "进度已保存。照片只在本机处理。" ? "还缺 " + need + " 张不同的照片，已保留草稿。" : note);
  return {
    ...commands,
    story, images, index, select, busy, phase, error, setError, status, goal, setGoal, edit, setEdit,
    attachment, setAttachment, resumeGoal, attempt, initialized, hasWork, need, title, copy, detail, setDetail,
    playing, setPlaying: play, clipData, reveal, savedId, savedAt, delivery, showDelivery, message,
    locked: pageLocked(story, index), player, input, restoreVideo,
  };
}
