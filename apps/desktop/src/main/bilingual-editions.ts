import {
  BILINGUAL_SCHEMA_VERSION,
  type BilingualCard,
  type BilingualDocument,
  type BilingualEdit,
  type BilingualEditionName,
  type BilingualXContent,
  type BilingualXhsContent,
  type GeneratedBilingualEdition,
  type GeneratedBilingualPage,
} from "../shared/bilingual.ts";
import {
  assertValidCards,
  assertValidX,
  newBilingualId,
  normalizeTags,
  sanitizeSources,
  xContent,
  xhsContent,
} from "./bilingual-store.ts";
import { appendCandidateAdoptionAudit, type CandidateAdoptionPlan } from "./structured-candidate-adoption.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown, label: string): string {
  if (typeof value !== "string") throw Error(label + "需为文本。");
  return value.trim();
}

function parsePages(raw: unknown): GeneratedBilingualPage[] {
  if (!Array.isArray(raw) || raw.length !== 4) throw Error("四页卡片需恰好四张。");
  return raw.map(value => {
    if (!isRecord(value) || typeof value.title !== "string" || typeof value.caption !== "string" || !Array.isArray(value.layers)) {
      throw Error("卡片内容需包含标题、配文与图层。");
    }
    if (value.layers.some(layer => !Array.isArray(layer))) throw Error("卡片图层格式无效。");
    return {
      title: value.title.trim(),
      caption: value.caption.trim(),
      layers: value.layers.map(layer => [...(layer as Array<string | number>)]),
    };
  });
}

function cardsFromPages(pages: GeneratedBilingualPage[], prefix: string): BilingualCard[] {
  return pages.map((page, index) => ({
    id: prefix + (index + 1),
    title: page.title.trim(),
    caption: page.caption.trim(),
    layers: page.layers.map(layer => [...layer]),
  }));
}

export function parseGeneratedEdition(raw: unknown): GeneratedBilingualEdition {
  if (!isRecord(raw) || !isRecord(raw.xhs) || !isRecord(raw.x)) throw Error("缺少待保存的双语版本。");
  const xhsRaw = raw.xhs;
  const xRaw = raw.x;
  const title = textOf(xhsRaw.title, "发布标题");
  if (!title || title.length > 40) throw Error("发布标题需为 1 至 40 字。");
  const body = textOf(xhsRaw.body, "正文");
  if (!body || Array.from(body.replace(/\s/g, "")).length > 180) throw Error("正文不能为空且不超过 180 字。");
  const tagsRaw = Array.isArray(xhsRaw.tags) ? xhsRaw.tags : [];
  const tags = normalizeTags(tagsRaw.filter((tag): tag is string => typeof tag === "string"));
  const pages = parsePages(xhsRaw.pages);
  const text = textOf(xRaw.text, "X 主帖");
  const postsRaw = Array.isArray(xRaw.posts) ? xRaw.posts : [];
  const posts = postsRaw.filter((post): post is string => typeof post === "string").map(post => post.trim()).filter(Boolean);
  const includeCards = xRaw.includeCards === true;
  const xCards = includeCards ? parsePages(xRaw.cards) : undefined;
  return {
    xhs: { title, body, tags, pages },
    x: { text, posts: posts.length ? posts : [text], ...(includeCards ? { includeCards: true, cards: xCards } : {}) },
  };
}

export function createBilingualDocument(
  edition: GeneratedBilingualEdition,
  input: { goal: string; notice?: string; sources?: unknown },
  now = new Date(),
): BilingualDocument {
  const goal = input.goal.trim();
  if (!goal || goal.length > 1500) throw Error("创作目标需为 1 至 1500 字。");
  const xhsCards = cardsFromPages(edition.xhs.pages, "c");
  assertValidCards(xhsCards);
  const xCards = edition.x.includeCards && edition.x.cards ? cardsFromPages(edition.x.cards, "x") : [];
  const xValue: BilingualXContent = {
    text: edition.x.text.trim(),
    posts: edition.x.posts.map(post => post.trim()).filter(Boolean),
    includeCards: Boolean(edition.x.includeCards),
    cards: xCards,
  };
  if (!xValue.posts.length) xValue.posts = [xValue.text];
  assertValidX(xValue);
  const iso = now.toISOString();
  return {
    schemaVersion: BILINGUAL_SCHEMA_VERSION,
    id: newBilingualId(now.getTime()),
    goal,
    createdAt: iso,
    updatedAt: iso,
    notice: typeof input.notice === "string" ? input.notice.slice(0, 12000) : "",
    sources: sanitizeSources(input.sources),
    xhs: {
      title: edition.xhs.title.trim(),
      body: edition.xhs.body.trim(),
      tags: edition.xhs.tags,
      cards: xhsCards,
      revision: 1,
      approval: "unapproved",
      history: [],
    },
    x: { ...xValue, revision: 1, approval: "unapproved", history: [] },
  };
}

function locateCard(cards: BilingualCard[], edit: BilingualEdit): number | null {
  if (edit.cardId !== undefined) {
    const index = cards.findIndex(card => card.id === edit.cardId);
    if (index < 0) throw Error("页码不符。");
    return index;
  }
  if (edit.pageIndex !== undefined) {
    if (!Number.isInteger(edit.pageIndex) || edit.pageIndex < 0 || edit.pageIndex >= cards.length) throw Error("页码不符。");
    return edit.pageIndex;
  }
  return null;
}

function applyCardEdit(cards: BilingualCard[], edit: BilingualEdit): boolean {
  const index = locateCard(cards, edit);
  const touchesCard = edit.title !== undefined || edit.caption !== undefined;
  if (index === null) {
    if (touchesCard) throw Error("请指定要修改的卡片。");
    return false;
  }
  const card = cards[index]!;
  let changed = false;
  if (edit.title !== undefined) {
    const next = edit.title.trim();
    if (next !== card.title) {
      if (card.locked && edit.source !== "manual") {
        throw Error("标题已锁定：对话改写不会覆盖，可手动编辑或先解锁。");
      }
      card.title = next;
      changed = true;
    }
  }
  if (edit.caption !== undefined) {
    const next = edit.caption.trim();
    if (next !== card.caption) {
      card.caption = next;
      changed = true;
    }
  }
  return changed;
}

function nextXhs(doc: BilingualDocument, content: BilingualXhsContent, now: Date): BilingualDocument {
  assertValidCards(content.cards);
  const at = now.toISOString();
  return {
    ...doc,
    updatedAt: at,
    xhs: {
      ...content,
      revision: doc.xhs.revision + 1,
      approval: "unapproved",
      history: [...doc.xhs.history, { revision: doc.xhs.revision, at, content: xhsContent(doc.xhs) }],
    },
    x: doc.x,
  };
}

function nextX(doc: BilingualDocument, content: BilingualXContent, now: Date): BilingualDocument {
  assertValidX(content);
  const at = now.toISOString();
  return {
    ...doc,
    updatedAt: at,
    x: {
      ...content,
      revision: doc.x.revision + 1,
      approval: "unapproved",
      history: [...doc.x.history, { revision: doc.x.revision, at, content: xContent(doc.x) }],
    },
    xhs: doc.xhs,
  };
}

export function editBilingualEdition(
  doc: BilingualDocument,
  edition: BilingualEditionName,
  edit: BilingualEdit,
  now = new Date(),
): BilingualDocument {
  if (edition === "xhs") {
    const content = xhsContent(doc.xhs);
    let changed = applyCardEdit(content.cards, edit);
    if (edit.deckTitle !== undefined) {
      const next = edit.deckTitle.trim();
      if (!next || next.length > 40) throw Error("发布标题需为 1 至 40 字。");
      if (next !== content.title) { content.title = next; changed = true; }
    }
    if (edit.body !== undefined) {
      const next = edit.body.trim();
      if (!next || Array.from(next.replace(/\s/g, "")).length > 180) throw Error("正文不能为空且不超过 180 字。");
      if (next !== content.body) { content.body = next; changed = true; }
    }
    if (edit.tags !== undefined) {
      const next = normalizeTags(edit.tags);
      if (JSON.stringify(next) !== JSON.stringify(content.tags)) { content.tags = next; changed = true; }
    }
    return changed ? nextXhs(doc, content, now) : doc;
  }
  const content = xContent(doc.x);
  const previousText = doc.x.text;
  const touchesXCard = edit.title !== undefined || edit.caption !== undefined;
  if (touchesXCard && (!content.includeCards || !content.cards.length)) {
    throw Error("当前 X 版本未附加图卡，可直接编辑 X 纯文字。");
  }
  let changed = applyCardEdit(content.cards, edit);
  if (edit.text !== undefined) {
    const next = edit.text.trim();
    if (!next) throw Error("X 主帖不能为空。");
    if (next !== content.text) {
      if (content.posts[0] === previousText) content.posts[0] = next;
      content.text = next;
      changed = true;
    }
  }
  if (edit.posts !== undefined) {
    const posts = edit.posts.map(post => post.trim()).filter(Boolean);
    if (!posts.length) throw Error("串帖至少需要一段英文。");
    if (JSON.stringify(posts) !== JSON.stringify(content.posts)) { content.posts = posts; changed = true; }
  }
  if (edit.includeCards !== undefined && edit.includeCards !== content.includeCards) {
    content.includeCards = edit.includeCards;
    if (edit.includeCards && content.cards.length === 0) content.cards = xhsContent(doc.xhs).cards;
    changed = true;
  }
  return changed ? nextX(doc, content, now) : doc;
}

function movedCards(cards: BilingualCard[], cardId: string, delta: number): BilingualCard[] | null {
  const index = cards.findIndex(card => card.id === cardId);
  if (index < 0) throw Error("页码不符。");
  const target = index + delta;
  if (target < 0 || target >= cards.length) throw Error("已经在页序边界。");
  const next = cards.map(card => ({ ...card, layers: card.layers.map(layer => [...layer]) }));
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

export function reorderEditionCard(
  doc: BilingualDocument,
  edition: BilingualEditionName,
  cardId: string,
  delta: number,
  now = new Date(),
): BilingualDocument {
  if (!Number.isInteger(delta) || delta === 0) throw Error("页序变化无效。");
  if (edition === "xhs") {
    const content = xhsContent(doc.xhs);
    content.cards = movedCards(content.cards, cardId, delta)!;
    return nextXhs(doc, content, now);
  }
  if (!doc.x.includeCards || !doc.x.cards.length) throw Error("当前 X 版本未附加图卡。");
  const content = xContent(doc.x);
  content.cards = movedCards(content.cards, cardId, delta)!;
  return nextX(doc, content, now);
}

export function setEditionCardLock(
  doc: BilingualDocument,
  edition: BilingualEditionName,
  cardId: string,
  locked: boolean,
  now = new Date(),
): BilingualDocument {
  if (edition === "x" && (!doc.x.includeCards || !doc.x.cards.length)) throw Error("当前 X 版本未附加图卡。");
  const source = edition === "xhs" ? doc.xhs : doc.x;
  const index = source.cards.findIndex(card => card.id === cardId);
  if (index < 0) throw Error("页码不符。");
  const cards = source.cards.map((card, position) => {
    if (position !== index) return card;
    const next = { ...card, layers: card.layers.map(layer => [...layer]) };
    if (locked) next.locked = true;
    else delete next.locked;
    return next;
  });
  const at = now.toISOString();
  if (edition === "xhs") return { ...doc, updatedAt: at, xhs: { ...doc.xhs, cards } };
  return { ...doc, updatedAt: at, x: { ...doc.x, cards } };
}

export function restoreEdition(
  doc: BilingualDocument,
  edition: BilingualEditionName,
  revision: number,
  now = new Date(),
): BilingualDocument {
  if (!Number.isInteger(revision) || revision < 1) throw Error("版本编号无效。");
  if (edition === "xhs") {
    const entry = doc.xhs.history.find(item => item.revision === revision);
    if (!entry) throw Error("未找到该历史版本。");
    const restored = structuredClone(entry.content);
    assertValidCards(restored.cards);
    const at = now.toISOString();
    return {
      ...doc,
      updatedAt: at,
      xhs: {
        ...restored,
        revision: doc.xhs.revision + 1,
        approval: "unapproved",
        history: [...doc.xhs.history, { revision: doc.xhs.revision, at, content: xhsContent(doc.xhs) }],
      },
      x: doc.x,
    };
  }
  const entry = doc.x.history.find(item => item.revision === revision);
  if (!entry) throw Error("未找到该历史版本。");
  const restored = structuredClone(entry.content);
  assertValidX(restored);
  const at = now.toISOString();
  return {
    ...doc,
    updatedAt: at,
    x: {
      ...restored,
      revision: doc.x.revision + 1,
      approval: "unapproved",
      history: [...doc.x.history, { revision: doc.x.revision, at, content: xContent(doc.x) }],
    },
    xhs: doc.xhs,
  };
}

export function approveEdition(
  doc: BilingualDocument,
  edition: BilingualEditionName,
  revision: number,
  now = new Date(),
): BilingualDocument {
  const current = edition === "xhs" ? doc.xhs : doc.x;
  if (!Number.isInteger(revision) || revision !== current.revision) throw Error("版本已变更，请重新核对。");
  if (current.approval === "approved") return doc;
  const at = now.toISOString();
  if (edition === "xhs") return { ...doc, updatedAt: at, xhs: { ...doc.xhs, approval: "approved" } };
  return { ...doc, updatedAt: at, x: { ...doc.x, approval: "approved" } };
}

/** Applies one frozen server-planned candidate diff to an xhs work, or rejects before returning a new document. */
export function applyCandidateAdoptionPlan(doc: BilingualDocument, plan: CandidateAdoptionPlan, now = new Date()): BilingualDocument {
  if (plan.workId !== doc.id) throw Error("采纳计划的目标作品与当前作品不一致。");
  if (plan.expectedRevision !== doc.xhs.revision) throw Error("采纳计划的修订已过期，请重新审阅当前作品。");
  if (plan.nextRevision !== plan.expectedRevision + 1 || plan.approvalAfter !== "unapproved") throw Error("采纳计划的下一修订或批准状态不合法。");
  const content = xhsContent(doc.xhs);
  const seen = new Set<string>();
  let changed = false;
  for (const change of plan.changes) {
    if (seen.has(change.field)) throw Error("采纳计划包含重复字段。");
    seen.add(change.field);
    if (change.field === "title") {
      if (content.title !== change.before) throw Error("标题旧值与计划不一致。");
      if (typeof change.after !== "string" || change.after !== change.after.trim()) throw Error("标题新值未按原文规范化。");
      content.title = change.after; changed = true;
    } else if (change.field === "body") {
      if (content.body !== change.before) throw Error("正文旧值与计划不一致。");
      if (typeof change.after !== "string" || change.after !== change.after.trim()) throw Error("正文新值未按原文规范化。");
      content.body = change.after; changed = true;
    } else if (change.field === "tags") {
      if (JSON.stringify(content.tags) !== JSON.stringify(change.before)) throw Error("话题标签旧值与计划不一致。");
      if (!Array.isArray(change.after) || JSON.stringify(normalizeTags(change.after)) !== JSON.stringify(change.after)) throw Error("话题标签新值未规范化。");
      content.tags = [...change.after]; changed = true;
    } else {
      const before = content.cards.map(card => ({ id: card.id, title: card.title, caption: card.caption }));
      if (JSON.stringify(before) !== JSON.stringify(change.before) || !Array.isArray(change.after) || change.after.length !== content.cards.length) {
        throw Error("卡片旧值与计划不一致。");
      }
      change.after.forEach((proposed, index) => {
        const card = content.cards[index]!;
        if (proposed.id !== card.id || typeof proposed.title !== "string" || typeof proposed.caption !== "string") throw Error("卡片身份或新值与计划不一致。");
        if (card.title === proposed.title && card.caption === proposed.caption) return;
        if (card.locked) throw Error("锁定卡片不能被采纳计划覆盖。");
        card.title = proposed.title; card.caption = proposed.caption; changed = true;
      });
    }
  }
  if (!changed || !plan.changes.length) throw Error("采纳计划没有可应用的字段变化。");
  const title = content.title.trim();
  const body = content.body.trim();
  if (!title || title.length > 40) throw Error("发布标题需为 1 至 40 字。");
  if (!body || Array.from(body.replace(/\s/g, "")).length > 180) throw Error("正文不能为空且不超过 180 字。");
  if (JSON.stringify(normalizeTags(content.tags)) !== JSON.stringify(content.tags)) throw Error("话题标签不符合约束。");
  const next = nextXhs(doc, content, now);
  return { ...next, notice: appendCandidateAdoptionAudit(doc.notice, plan) };
}
