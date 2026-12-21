import type { RefObject } from "react";
import { errorText } from "../ipc.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import { followup, planProduction } from "../../shared/production-plan.ts";
import { consultationReply, localReply, wantsReel } from "../../shared/story-intent.ts";
import {
  clearPending, count, current, examples, missing, pending, photo, sample,
  validate, verifiedPlan, verifyStory, work,
  type Story, type StoryAttachment,
} from "./art.ts";
import { pageLocked, parsePageCommand, reorderPages, setPageLock } from "./story-locks.ts";
import { loadClip, wantsMp4, type ClipData } from "./story-video.ts";
import { wantsBilingualEdition, type GeneratedBilingualEdition } from "../../shared/bilingual.ts";
import { useBilingualStore } from "./bilingual-store.ts";

export interface StoryCommandDeps {
  story: Story;
  images: string[];
  index: number;
  goal: string;
  edit: boolean;
  busy: string;
  attachment?: StoryAttachment;
  resumeGoal: string;
  initialized: boolean;
  clipData?: ClipData;
  detail: { title: string; caption: string };
  need: number;
  hasWork: boolean;
  reveal?: string;
  loading: RefObject<boolean>;
  stops: RefObject<number>;
  setStory(value: Story): void;
  setVideo(value?: ClipData): void;
  setBusy(value: string): void;
  setError(value: string): void;
  setGoal(value: string): void;
  setEdit(value: boolean): void;
  setAttempt(value: string): void;
  setDetail(value: { title: string; caption: string }): void;
  play(value: boolean): void;
  attach(value?: StoryAttachment): void;
  offer(value: string): void;
  status(value: string): void;
  task(label: string, job: () => Promise<unknown>): Promise<void>;
  commit(next: Story, page?: number, checkpoint?: boolean): Promise<void>;
}

export interface StoryCommands {
  submit(): void;
  example(n: number): void;
  stop(): void;
  clearAttachment(): void;
  resume(): void;
  discard(): void;
  returnFromError(): void;
  save(): void;
  editCurrent(): void;
  toggleLock(): void;
  movePage(delta: number): void;
  movie(): void;
  importPhotos(files: File[]): void;
  revealWork(): void;
}

export function createStoryCommands(deps: StoryCommandDeps): StoryCommands {
  const {
    story, images, index, goal, edit, busy, attachment, resumeGoal, initialized, clipData,
    detail, need, hasWork, reveal, loading, stops,
    setStory, setVideo, setBusy, setError, setGoal, setEdit, setAttempt,
    setDetail, play, attach, offer, status, task, commit,
  } = deps;

  async function generate(n = -1, submitted = goal, resume = false) {
    const text = submitted.trim();
    if (!initialized || loading.current || edit) return;
    if (n < 0 && !text) return;
    const answer = n < 0 && localReply(text);
    if (answer) { setAttempt(""); setGoal(""); setError(""); status(answer); return; }
    const bilingualOpen = Boolean(n < 0 && useBilingualStore.getState().doc);
    if (n < 0) {
      const reply = consultationReply(text, images.length > 0 || bilingualOpen, bilingualOpen);
      if (reply) { setAttempt(""); setGoal(""); setError(""); status(reply); return; }
    }
    if (resumeGoal && !resume && !window.confirm("重新创作将放弃中断任务，可能再次调用模型。继续吗？")) return;
    const accountId = useCreatorAccountStore.getState().account?.currentId ?? null;
    const activeAttachment = attachment && (attachment.accountId ?? accountId) === accountId ? attachment : undefined;
    if (attachment && !activeAttachment) attach(undefined);
    const command = n < 0 && (images.length > 0 || bilingualOpen) ? parsePageCommand(text) : null;
    if (command) {
      if (bilingualOpen) {
        setAttempt(""); setGoal("");
        await task("正在更新双语版本…", async () => {
          const message = await useBilingualStore.getState().chatEdit(command.kind, command.value, command.page);
          status(message ?? "正在处理当前操作，请稍候再试。");
        });
        return;
      }
      const target = command.page ?? index;
      if (target < 0 || target >= story.pages.length) { setError("当前版本没有这一页。"); return; }
      if (command.kind === "title" && pageLocked(story, target)) {
        setAttempt(""); setGoal("");
        status("这张卡片的标题已锁定。可在专注编辑中解锁，或直接手动修改。");
        return;
      }
      setAttempt(""); setGoal("");
      await task("正在更新当前版本…", async () => {
        const pages = story.pages.map((pageItem, position) =>
          position !== target ? pageItem
            : command.kind === "title" ? { ...pageItem, title: command.value } : { ...pageItem, caption: command.value },
        );
        await commit({ ...story, saved: undefined, pages }, target);
        status("已更新当前版本，可在历史版本中撤回。");
      });
      return;
    }
    const action = n < 0 && !activeAttachment && followup(text);
    if (action && story.saved) {
      const id = story.saved;
      setAttempt("");
      await task(action.steps.slice(2).join(" → ") || "正在核对现有作品…", async () => {
        const format = action.format === "images" && /视频/.test(text) ? (clipData?.voice ? "voice" : "video") : action.format;
        const { version } = await work<{ version: string }>("prepare", { id, format });
        if (format !== "images") { setVideo(await loadClip(id, true, format === "voice")); play(true); }
        let result = "已复用当前作品，无需重新生成。";
        if (action.edit) result = await work<string>("edit-jy", { id, format, version });
        if (action.draft && /(?:存入|存到|上传到|保存到|存为|存小红书)/.test(text))
          result = await work<string>("save-xhs", { id, format, version });
        status(result); setGoal("");
      });
      return;
    }
    if (n < 0 && wantsBilingualEdition(text)) {
      setAttempt(text);
      await task("正在生成双语版本…", async () => {
        const token = stops.current;
        const result = await work<{ edition: GeneratedBilingualEdition; notice?: string; sources?: unknown }>(
          "story-bilingual",
          { goal: text, attachment: activeAttachment },
        );
        if (token !== stops.current) return;
        const doc = await useBilingualStore.getState().saveEdition(result.edition, text, result.notice, result.sources);
        if (!doc) throw Error(useBilingualStore.getState().error || "双语版本未能保存。");
        setGoal(""); setAttempt(""); attach(undefined);
        status("双语版本已保存，可在右侧分别改稿、核对与本地模拟交接。");
      });
      return;
    }
    if (useBilingualStore.getState().doc) useBilingualStore.getState().close();
    if (missing(story) && !window.confirm("当前仍有待补照片。确定替换这份未完成的创作吗？")) return;
    setAttempt(n < 0 ? text : examples[n]);
    if (n < 0 && /(?:[五六七八九]|[5-9]|1\d)张(?:图|照片)|(?:[五六七八九]|[5-9])页/.test(text)) { setError("当前支持一张封面和三张内页，请调整页数。"); return; }
    if (n < 0 && planProduction(text).unsupported) { setError("当前支持中文旁白，暂不支持配乐或自定义音色。"); return; }
    const localPhotos = /(?:实拍|示例照片|真实图片|导入照片|用照片|张照片)/.test(text) && !/不要照片|不用照片|无需照片/.test(text);
    if (n < 0 && localPhotos && /(?:搜索|检索|下载|网上找|自动找).{0,12}(?:图|照|素材)/.test(text)) {
      setError("尚不能自动确认照片使用权。可改用本机三张照片，或要求绘制示意图。"); return;
    }
    await task(n < 0 ? "正在生成图文…" : "正在本地绘制…", async () => {
      const token = stops.current;
      if (n < 0 && wantsMp4(text) && !await work<boolean>("video-ready"))
        throw Error("未检测到可用的本机 FFmpeg 和 ffprobe。可改为普通无声短片。");
      if (token !== stops.current) return;
      const checkpoint = n < 0 && !activeAttachment && !localPhotos;
      if (!resume) {
        if (resumeGoal) { await clearPending(); offer(""); }
        if (checkpoint) await pending(text);
      }
      let next: Story;
      if (n >= 0) next = sample(n);
      else {
        const create = () => work<Pick<Story, "pages" | "notice">>("story-create", { goal: text, attachment: activeAttachment });
        const result = await (checkpoint ? verifiedPlan(text, resume ? undefined : create) : create())
          .catch(async (err) => { if (checkpoint && !resume) await clearPending(); throw err; });
        if (checkpoint) offer(text);
        if (token !== stops.current) { await clearPending(); offer(""); return; }
        if (activeAttachment && "reference" in activeAttachment && activeAttachment.reference)
          result.notice = [activeAttachment.reference, result.notice].filter(Boolean).join("\n\n");
        next = { ...result, goal: text, mode: localPhotos ? "本地照片" : "AI 创作", photos: [] };
      }
      setBusy("正在检查画面…");
      await commit(next, 0, checkpoint);
      if (checkpoint) { await clearPending(); offer(""); }
      setGoal(""); setAttempt(""); attach(undefined);
    });
  }

  async function importPhotos(files: File[]) {
    if (!files.length) return;
    await task("正在处理本机照片…", async () => {
      const photos = [...story.photos];
      let slot = index ? index - 1 : Math.max(0, photos.length % 3);
      for (const file of files.slice(0, 3)) {
        const src = await photo(file);
        if (photos.some((item, k) => item === src && k !== slot)) throw Error("照片重复。请选择三张不同的示例。");
        photos[slot] = src; slot = (slot + 1) % 3;
      }
      await commit({ ...story, photos, saved: undefined }, slot === 0 ? 0 : slot + 1);
    });
  }

  function movie() {
    void task("准备视频…", async () => { validate(story); await commit({ ...story, goal: story.goal + "，转视频", saved: undefined }, index); });
  }

  const page = story.pages[index] ?? story.pages[0];
  function save() {
    if (!hasWork || loading.current) return;
    void task(edit ? "保存修改…" : "正在保存…", async () => {
      if (edit) {
        const nextTitle = detail.title.trim(), caption = detail.caption.trim();
        if (count(nextTitle) < 2 || count(caption) < 8) throw Error("标题至少 2 字，正文至少 8 字。");
        if (nextTitle !== page.title || caption !== page.caption) {
          const notice = story.notice && !story.notice.startsWith("手动改稿") ? "手动改稿后请重新核对原始资料。\n" + story.notice : story.notice;
          await commit({ ...story, saved: undefined, notice, pages: story.pages.map((p, i) => i === index ? { ...p, title: nextTitle, caption } : p) }, index);
          setEdit(false); return;
        }
      }
      if (reveal) {
        const reel = clipData?.bytes;
        if (wantsReel(story.goal) && !wantsMp4(story.goal) && !reel) throw Error("请先重新生成短片。");
        await verifyStory(reveal, story, images, wantsMp4(story.goal) ? undefined : reel);
        if (wantsMp4(story.goal)) await work("read", { id: reveal, part: planProduction(story.goal).format === "voice" ? "voice" : "mp4" });
      } else if (!need) { await commit(story, index); setEdit(false); return; }
      await current(story);
      setEdit(false);
      status(reveal ? "已保存并核对作品，未创建副本。" : "草稿已保存。");
    });
  }

  function editCurrent() {
    if (busy || !page) return;
    setDetail({ title: page.title, caption: page.caption });
    setEdit(true); play(false); setError("");
  }

  function toggleLock() {
    if (busy || !story.pages[index]) return;
    const next = setPageLock(story, index, !pageLocked(story, index));
    setStory(next);
    void current(next).catch((e) => setError(errorText(e)));
    status(pageLocked(next, index) ? "已锁定第 " + (index + 1) + " 页标题，对话改写不会覆盖。" : "已解锁第 " + (index + 1) + " 页标题。");
  }

  function movePage(delta: number) {
    if (busy || edit || loading.current) return;
    const moved = reorderPages(story, index, delta);
    if (!moved) { status("已经在页序边界。"); return; }
    void task("正在调整页序…", async () => {
      await commit({ ...moved.story, saved: undefined }, moved.index);
      status("页序已更新，画面与标题一起移动。");
    });
  }

  return {
    submit: () => void generate(attachment ? -1 : examples.indexOf(goal.trim())),
    example: (n) => void generate(n),
    stop: () => { stops.current++; void work("story-stop").catch((e) => setError(errorText(e))); },
    clearAttachment: () => attach(undefined),
    resume: () => void generate(-1, resumeGoal, true),
    discard: () => void task("正在清理…", async () => { await clearPending(); offer(""); }),
    returnFromError: () => { setAttempt(""); setError(""); status("已返回上次创作。"); },
    save, editCurrent, toggleLock, movePage, movie, importPhotos,
    revealWork: () => { if (reveal) void work("reveal", { id: reveal }).catch((e) => setError(errorText(e))); },
  };
}
