// Live SVG rendering of MUSE_STATE_GRAPH. Every node is a mood, every arrow a
// MuseTransitionEdge; the current mood and the last transition are highlighted
// from the reactive muse store. Colours come exclusively from design tokens.

import type { MuseMoodState } from "../../../../../packages/core/src/muse-3d/types.ts";
import {
  MUSE_GRAPH_NODE_RADIUS,
  activeMuseTransitionKey,
  buildMuseGraphGeometry,
  museEdgeKey,
  type MuseGraphTransition,
} from "./muse-studio-model.ts";

const GEOMETRY = buildMuseGraphGeometry();

export interface MuseStateGraphProps {
  mood: MuseMoodState;
  transition: MuseGraphTransition | null;
}

export function MuseStateGraph({ mood, transition }: MuseStateGraphProps) {
  const activeEdge = activeMuseTransitionKey(transition);
  return (
    <svg
      className="muse-state-graph"
      viewBox={`0 0 ${GEOMETRY.width} ${GEOMETRY.height}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Muse 互动状态图"
      data-muse-graph
      data-muse-graph-mood={mood}
      data-muse-graph-transition={activeEdge ?? ""}
    >
      <defs>
        <marker
          id="muse-graph-arrow"
          viewBox="0 0 6 6"
          refX="5"
          refY="3"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path className="muse-graph-arrow" d="M0,0 L6,3 L0,6 Z" />
        </marker>
        <marker
          id="muse-graph-arrow-active"
          viewBox="0 0 6 6"
          refX="5"
          refY="3"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path className="muse-graph-arrow muse-graph-arrow--active" d="M0,0 L6,3 L0,6 Z" />
        </marker>
      </defs>
      <g className="muse-graph-edges">
        {GEOMETRY.edges.map((edge) => {
          const key = museEdgeKey(edge.from, edge.to);
          const active = key === activeEdge;
          return (
            <path
              key={key}
              className={`muse-graph-edge${active ? " is-active" : ""}`}
              d={edge.path}
              markerEnd={`url(#${active ? "muse-graph-arrow-active" : "muse-graph-arrow"})`}
              data-muse-graph-edge={key}
              data-edge-from={edge.from}
              data-edge-to={edge.to}
              data-active={active ? "true" : undefined}
            />
          );
        })}
      </g>
      <g className="muse-graph-nodes">
        {GEOMETRY.nodes.map((node) => {
          const active = node.mood === mood;
          return (
            <g
              key={node.mood}
              className={`muse-graph-node${active ? " is-active" : ""}`}
              transform={`translate(${node.x} ${node.y})`}
              data-muse-graph-node={node.mood}
              data-active={active ? "true" : undefined}
            >
              <circle className="muse-graph-node-dot" r={MUSE_GRAPH_NODE_RADIUS} />
              <text className="muse-graph-node-label" y={-2} textAnchor="middle">
                {node.label}
              </text>
              <text className="muse-graph-node-mood" y={9} textAnchor="middle">
                {node.mood}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
