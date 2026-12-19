const body = document.body;
const pauseBtn = document.getElementById("btn-motion-toggle");
const replayBtn = document.getElementById("btn-motion-replay");
const galleryWindow = document.getElementById("gallery-window");
const galleryTrack = document.getElementById("gallery-track");
const prevBtn = document.getElementById("btn-gallery-prev");
const nextBtn = document.getElementById("btn-gallery-next");

/* 1. Motion pause / replay */
pauseBtn?.addEventListener("click", () => {
  const paused = body.classList.toggle("motion-paused");
  pauseBtn.setAttribute("aria-pressed", String(paused));
  pauseBtn.textContent = paused ? "继续动效" : "暂停动效";
});

replayBtn?.addEventListener("click", () => {
  const copy = document.querySelector(".hero-copy");
  if (!copy) return;
  const clone = copy.cloneNode(true);
  copy.replaceWith(clone);
});

/* 2. Gallery Spotlight hover + drag scroll + steppers */
const cards = [...document.querySelectorAll(".feature-card")];
const lightbox = document.getElementById("lightbox-dialog");
const lightboxImg = document.getElementById("lightbox-img");
const lightboxTitle = document.getElementById("lightbox-title");

for (const card of cards) {
  card.addEventListener("pointerenter", () => {
    galleryTrack?.classList.add("has-active");
    card.classList.add("is-active");
  });
  card.addEventListener("pointerleave", () => {
    card.classList.remove("is-active");
    if (!galleryTrack?.querySelector(".feature-card.is-active")) {
      galleryTrack?.classList.remove("has-active");
    }
  });
  card.addEventListener("click", () => {
    if (galleryWindow?.dataset.dragged === "1") return;
    const img = card.querySelector("img");
    const heading = card.querySelector("h3");
    if (img && lightbox && lightboxImg && lightboxTitle) {
      lightboxImg.src = img.src;
      lightboxImg.alt = img.alt;
      lightboxTitle.textContent = heading?.textContent ?? "";
      lightbox.showModal();
    }
  });
}

prevBtn?.addEventListener("click", () => {
  galleryWindow?.scrollBy({ left: -370, behavior: "smooth" });
});
nextBtn?.addEventListener("click", () => {
  galleryWindow?.scrollBy({ left: 370, behavior: "smooth" });
});

if (galleryWindow) {
  let down = false;
  let startX = 0;
  let startScroll = 0;
  galleryWindow.addEventListener("pointerdown", (e) => {
    down = true;
    galleryWindow.dataset.dragged = "0";
    startX = e.clientX;
    startScroll = galleryWindow.scrollLeft;
    galleryWindow.classList.add("is-dragging");
  });
  window.addEventListener("pointermove", (e) => {
    if (!down) return;
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 6) galleryWindow.dataset.dragged = "1";
    galleryWindow.scrollLeft = startScroll - dx;
  });
  window.addEventListener("pointerup", () => {
    down = false;
    galleryWindow.classList.remove("is-dragging");
    setTimeout(() => { galleryWindow.dataset.dragged = "0"; }, 40);
  });
}

/* 3. Proof Tabs */
const proofTabs = [...document.querySelectorAll(".proof-tab")];
const proofPanels = [...document.querySelectorAll(".proof-panel")];
for (const tab of proofTabs) {
  tab.addEventListener("click", () => {
    const id = tab.dataset.proofTab;
    for (const t of proofTabs) t.classList.toggle("is-active", t === tab);
    for (const p of proofPanels) p.hidden = p.dataset.proofPanel !== id;
  });
}

/* 4. Interactive Harness Simulator */
const SIM_DATA = {
  "zero-to-one": {
    stageRule: "商业阶段：0→1 冷启动验证\n门禁规则：严守内容不可能三角与幂律涨粉规律；抑制低质高频日更，优先打磨单条 10x 精品并验证 1v1 付费需求。",
    replies: {
      xiaohongshu: "标题（17 字）：别再装 5 个 AI 工具了，我只留这 2 个\n\n前 110 字钩子分：95/100（张力：有 · 冗余：0%）\n· 建议 1：直接用真实耗时对比开篇\n· 建议 2：已触发生成 3:4 信息图卡（1080×1440）\n· 阶段提醒：本周集中磨透这 1 篇，不建议凑日更。",
      "wechat-mp": "标题（21 字）：一人公司 AI 写作流：先做对标再谈提效\n\n结构：结论先行 → 6 维拆解表 → 7 天打磨验收单\n· 排版：公众号内联 HTML（极简蓝主题，防样式丢失）\n· 合规：已拦截违规导流词，等待人工终审（Draft-First）",
    },
  },
  "one-to-n": {
    stageRule: "商业阶段：1→100 超级个体放大\n门禁规则：人掌舵 20% 核心判断，AI 执行 80% 结构化复制（多平台改写、配图卡片、排期空档建议）。",
    replies: {
      xiaohongshu: "一键拆解已就绪（基于同一母稿）：\n· 小红书：17 字短标题 + 4 页 3:4 信息图卡\n· 公众号：2.35:1 + 1:1 双封面 + 内联 HTML\n· 抖音：前 3 秒冲突钩子 + .webm 图文短视频\n\n所有操作仅写入本地草稿箱，等待你最终确认。",
      "wechat-mp": "多平台分发矩阵已完成：\n1. 母稿 → 公众号（长文深度版）\n2. 摘要 → 小红书（卡片版 · 零 AI 腔）\n3. 脚本 → 抖音/视频号（竖屏 9:16 分镜）\n\n点击「加入排期」即可同步至本周空档。",
    },
  },
};

let simStage = "zero-to-one";
let simPlatform = "xiaohongshu";
const simContextEl = document.getElementById("sim-context");
const simOutputEl = document.getElementById("sim-output");

function renderSim() {
  const entry = SIM_DATA[simStage];
  if (!entry || !simContextEl || !simOutputEl) return;
  const label = simPlatform === "xiaohongshu" ? "小红书（标题 ≤ 20 字）" : "微信公众号（16–28 字 · 内联 HTML）";
  simContextEl.textContent = `${entry.stageRule}\n\n当前工坊平台：${label}\n自动注入：CreatorProfile + 禁用词红线 + STYLE.md`;
  simOutputEl.textContent = entry.replies[simPlatform];
}

for (const btn of document.querySelectorAll("[data-sim-stage]")) {
  btn.addEventListener("click", () => {
    simStage = btn.dataset.simStage;
    for (const b of document.querySelectorAll("[data-sim-stage]")) {
      b.classList.toggle("is-active", b === btn);
    }
    renderSim();
  });
}
for (const btn of document.querySelectorAll("[data-sim-platform]")) {
  btn.addEventListener("click", () => {
    simPlatform = btn.dataset.simPlatform;
    for (const b of document.querySelectorAll("[data-sim-platform]")) {
      b.classList.toggle("is-active", b === btn);
    }
    renderSim();
  });
}
renderSim();

/* 5. Interactive 6-Step Creator Loop */
const STEPS = [
  {
    title: "1. 冷启动体检 · 一眼看清就绪状态",
    desc: "打开应用停在「今日」页即可看到就绪进度条，点击直达 6 项环境健康体检卡（存储、AI 模型、AI 配图、创作者档案、文风指南、MCP 只读源）。",
    cmd: "$ mediadesk doctor",
    img: "assets/shot-doctor.png",
  },
  {
    title: "2. 创作者档案 · 阶段门禁与对标对手",
    desc: "配置赛道、读者痛点、商业阶段（0→1 / 1→100）、变现 MVP 与对标对手；Pi 助手每一轮都会按你的口径写作，绝不套话连篇。",
    cmd: "$ mediadesk profile set --stage zero-to-one",
    img: "assets/shot-profile.png",
  },
  {
    title: "3. 灵感与爆款 · 选好平台直通工坊",
    desc: "在「今日」记下一句灵感或拉取爆款选题，直接选定目标平台排期或一键转为草稿进入工坊，无需跨页重新填写。",
    cmd: "$ mediadesk idea add --title \"选题\"",
    img: "assets/shot-today.png",
  },
  {
    title: "4. Pi 助手 · 对话改稿与内嵌生图",
    desc: "Pi 自动感知你当前选中的平台，支持段落级 Diff 审阅、直接生成 1080×1440 卡片/封面/分镜，一键入库并插入当前草稿。",
    cmd: "generate_card_images · local fallback ready",
    img: "assets/shot-multimodal.png",
  },
  {
    title: "5. 一键审校 · 前 110 字钩子分",
    desc: "合并标题评分、错别字、排版规范、平台合规与前 ~110 字（≈5 秒）钩子张力诊断，量化提示冗余删减比例。",
    cmd: "$ mediadesk draft check <draft-id>",
    img: "assets/shot-review.png",
  },
  {
    title: "6. 排期与草稿箱 · 严守人工终审",
    desc: "工坊一键「加入排期」，排期页一键「改稿」跳回对应草稿。全部 8 大平台仅推入草稿箱，绝不越权自动公开发布。",
    cmd: "$ mediadesk schedule next-slot --platform wechat-mp",
    img: "assets/shot-schedule.png",
  },
];

const stepBtns = [...document.querySelectorAll(".step-btn")];
const stepTitle = document.getElementById("step-title");
const stepDesc = document.getElementById("step-desc");
const stepCmd = document.getElementById("step-cmd");
const stepImg = document.getElementById("step-img");

function selectStep(index) {
  const s = STEPS[index];
  if (!s) return;
  for (const [i, btn] of stepBtns.entries()) btn.classList.toggle("is-active", i === index);
  if (stepTitle) stepTitle.textContent = s.title;
  if (stepDesc) stepDesc.textContent = s.desc;
  if (stepCmd) stepCmd.textContent = s.cmd;
  if (stepImg) { stepImg.src = s.img; stepImg.alt = s.title; }
}
for (const [i, btn] of stepBtns.entries()) {
  btn.addEventListener("click", () => selectStep(i));
}

/* 6. Dialog wiring */
for (const trigger of document.querySelectorAll("[data-open-dialog]")) {
  trigger.addEventListener("click", () => {
    const target = document.getElementById(trigger.dataset.openDialog);
    if (target instanceof HTMLDialogElement) target.showModal();
  });
}
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.querySelector(".dialog-close")?.addEventListener("click", () => dialog.close());
}
