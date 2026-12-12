// Pure Motion Studio model: the 9-state trigger deck, the 3 finish options and
// the deterministic SVG geometry for MUSE_STATE_GRAPH. No DOM, no React, so it
// can be unit tested and always lays the graph out identically.

import { MUSE_STATE_GRAPH } from "../../../../../packages/core/src/muse-3d/state-machine.ts";
import type {
  MuseInteractionEvent,
  MuseMaterialFinish,
  MuseMoodState,
  MusePetSkin,
  MuseStateGraph,
} from "../../../../../packages/core/src/muse-3d/types.ts";

export interface MuseGraphTransition {
  from: MuseMoodState;
  to: MuseMoodState;
}

export interface MuseTrigger {
  mood: MuseMoodState;
  label: string;
  event: MuseInteractionEvent;
}

export interface MuseFinishOption {
  finish: MuseMaterialFinish;
  label: string;
}

export interface MuseSkinOption {
  skin: MusePetSkin;
  label: string;
}

export interface MuseGraphNode {
  mood: MuseMoodState;
  label: string;
  x: number;
  y: number;
}

export interface MuseGraphEdge {
  from: MuseMoodState;
  to: MuseMoodState;
  trigger: string;
  path: string;
}

export interface MuseGraphGeometry {
  width: number;
  height: number;
  nodes: MuseGraphNode[];
  edges: MuseGraphEdge[];
}

export const MUSE_GRAPH_NODE_RADIUS = 22;

const GRAPH_WIDTH = 320;
const GRAPH_HEIGHT = 360;
const ARROW_TRIM = MUSE_GRAPH_NODE_RADIUS + 4;
const EDGE_BEND = 12;

/** Crisp bilingual badges: the Chinese label is the primary node caption. */
const MUSE_MOOD_LABELS: Record<MuseMoodState, string> = {
  alert: "警示",
  celebrating: "庆祝",
  thinking: "思考",
  writing: "写作",
  syncing: "同步",
  listening: "倾听",
  curious: "好奇",
  idle: "休息",
  sleeping: "休眠",
};

// Priority-layered constellation: alert on top, sleeping at the bottom.
const NODE_POSITIONS: Record<MuseMoodState, { x: number; y: number }> = {
  alert: { x: 160, y: 30 },
  celebrating: { x: 160, y: 92 },
  thinking: { x: 70, y: 152 },
  writing: { x: 160, y: 152 },
  syncing: { x: 250, y: 152 },
  listening: { x: 105, y: 214 },
  curious: { x: 215, y: 214 },
  idle: { x: 160, y: 270 },
  sleeping: { x: 160, y: 320 },
};

/** Ordered by priority ascending so every trigger can win from the previous one. */
export const MUSE_TRIGGER_DECK: readonly MuseTrigger[] = [
  { mood: "sleeping", label: "休眠", event: { type: "sleep" } },
  { mood: "idle", label: "休息", event: { type: "agent-abort" } },
  { mood: "curious", label: "好奇", event: { type: "poke" } },
  { mood: "listening", label: "倾听", event: { type: "listen-start" } },
  { mood: "thinking", label: "思考", event: { type: "agent-prompt" } },
  { mood: "writing", label: "写作", event: { type: "editor-typing" } },
  { mood: "syncing", label: "同步", event: { type: "sync-start" } },
  { mood: "celebrating", label: "庆祝", event: { type: "agent-complete" } },
  { mood: "alert", label: "警示", event: { type: "alert", reason: "Motion Studio 预览" } },
];

export const MUSE_FINISH_OPTIONS: readonly MuseFinishOption[] = [
  { finish: "porcelain", label: "瓷白" },
  { finish: "liquid-glass", label: "液态玻璃" },
  { finish: "graphite", label: "石墨" },
];

export const MUSE_SKIN_OPTIONS: readonly MuseSkinOption[] = [
  { skin: "red-panda", label: "小熊猫" },
  { skin: "sea-otter", label: "小海獭" },
  { skin: "ragdoll-kitten", label: "布偶猫" },
];

const MUSE_PET_STATUS_LABELS: Record<MuseMoodState, string> = {
  idle: "陪伴中",
  curious: "好奇中",
  listening: "聆听中",
  thinking: "思考中",
  writing: "写作中",
  syncing: "同步中",
  celebrating: "开心庆祝",
  sleeping: "休息中",
  alert: "需关注",
};

export function musePetStatusLabel(mood: MuseMoodState): string {
  return MUSE_PET_STATUS_LABELS[mood];
}

export function museEdgeKey(from: MuseMoodState, to: MuseMoodState): string {
  return `${from}->${to}`;
}

export function activeMuseTransitionKey(
  transition: MuseGraphTransition | null | undefined,
): string | null {
  return transition ? museEdgeKey(transition.from, transition.to) : null;
}

function edgePath(a: MuseGraphNode, b: MuseGraphNode, bendSign: number): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return "";
  const ux = dx / length;
  const uy = dy / length;
  const sx = a.x + ux * ARROW_TRIM;
  const sy = a.y + uy * ARROW_TRIM;
  const ex = b.x - ux * ARROW_TRIM;
  const ey = b.y - uy * ARROW_TRIM;
  const bend = EDGE_BEND * bendSign;
  const cx = (sx + ex) / 2 - uy * bend;
  const cy = (sy + ey) / 2 + ux * bend;
  return `M${sx.toFixed(2)},${sy.toFixed(2)} Q${cx.toFixed(2)},${cy.toFixed(2)} ${ex.toFixed(2)},${ey.toFixed(2)}`;
}

export function buildMuseGraphGeometry(
  graph: MuseStateGraph = MUSE_STATE_GRAPH,
): MuseGraphGeometry {
  const nodes = graph.states.map((mood) => ({
    mood,
    label: MUSE_MOOD_LABELS[mood],
    ...NODE_POSITIONS[mood],
  }));
  const byMood = new Map(nodes.map((node) => [node.mood, node]));
  const order = new Map(graph.states.map((mood, index) => [mood, index]));
  const edges = graph.edges.map((edge) => {
    const from = byMood.get(edge.from);
    const to = byMood.get(edge.to);
    if (!from || !to) {
      throw new Error(`Muse graph edge ${edge.from}->${edge.to} references an unknown mood`);
    }
    const fromIndex = order.get(edge.from) ?? 0;
    const toIndex = order.get(edge.to) ?? 0;
    return {
      from: edge.from,
      to: edge.to,
      trigger: edge.trigger,
      path: edgePath(from, to, fromIndex < toIndex ? 1 : -1),
    };
  });
  return { width: GRAPH_WIDTH, height: GRAPH_HEIGHT, nodes, edges };
}
