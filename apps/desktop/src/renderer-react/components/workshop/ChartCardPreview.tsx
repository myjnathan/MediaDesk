import type { StudioChartCardRenderResponse } from "../../../shared/ipc-studio-types.ts";

const PAD_TEXT = 64;

function arcPath(cx: number, cy: number, outer: number, inner: number, start: number, end: number): string {
  const sweep = Math.min(359.999, Math.max(-359.999, end - start));
  const a0 = ((start - 90) * Math.PI) / 180;
  const a1 = ((start + sweep - 90) * Math.PI) / 180;
  const outerStart = [cx + outer * Math.cos(a0), cy + outer * Math.sin(a0)];
  const outerEnd = [cx + outer * Math.cos(a1), cy + outer * Math.sin(a1)];
  const innerEnd = [cx + inner * Math.cos(a1), cy + inner * Math.sin(a1)];
  const innerStart = [cx + inner * Math.cos(a0), cy + inner * Math.sin(a0)];
  const large = Math.abs(sweep) > 180 ? 1 : 0;
  return [
    `M ${outerStart[0]!.toFixed(2)} ${outerStart[1]!.toFixed(2)}`,
    `A ${outer} ${outer} 0 ${large} 1 ${outerEnd[0]!.toFixed(2)} ${outerEnd[1]!.toFixed(2)}`,
    `L ${innerEnd[0]!.toFixed(2)} ${innerEnd[1]!.toFixed(2)}`,
    `A ${inner} ${inner} 0 ${large} 0 ${innerStart[0]!.toFixed(2)} ${innerStart[1]!.toFixed(2)}`,
    "Z",
  ].join(" ");
}

// Renders the chart as live SVG DOM (no raw HTML injection). Series fills come
// from the token-derived palette sent by the main process, so themes stay
// single-sourced.
export function ChartCardPreview({ card }: { card: StudioChartCardRenderResponse }) {
  const titleBaseline = PAD_TEXT + 42;
  const subtitleBaseline = titleBaseline + (card.title.length > 0 ? 52 : 0) + 22;
  const isPolar = card.chartType === "pie" || card.chartType === "donut";
  const isHorizontal = card.chartType === "horizontal-bar";

  const colorOf = (dataIndex: number): string => {
    const datum = card.data[dataIndex];
    const key = datum ? (datum.group ?? datum.category) : "";
    const match = card.legend.find((item) => item.label === key) ?? card.legend[0];
    return card.colors[match ? match.seriesIndex : 0] ?? "var(--studio-accent)";
  };

  const cx = card.plot.x + card.plot.width / 2;
  const cy = card.plot.y + card.plot.height / 2;
  const outer = Math.min(card.plot.width, card.plot.height) * 0.44;
  const inner = card.chartType === "donut" ? outer * 0.55 : 0;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${card.width} ${card.height}`}
      width={card.width}
      height={card.height}
      role="img"
    >
      <rect
        className="chart-bg"
        x={0}
        y={0}
        width={card.width}
        height={card.height}
        fill="var(--studio-bg)"
      />
      {card.title.length > 0 ? (
        <text
          className="chart-title"
          x={PAD_TEXT}
          y={titleBaseline}
          fill="var(--studio-title)"
          fontSize={52}
          fontWeight={700}
        >
          {card.title}
        </text>
      ) : null}
      {card.subtitle.length > 0 ? (
        <text
          className="chart-subtitle"
          x={PAD_TEXT}
          y={subtitleBaseline}
          fill="var(--studio-muted)"
          fontSize={30}
        >
          {card.subtitle}
        </text>
      ) : null}

      {isPolar ? (
        <>
          {card.slices.map((slice) => (
            <path
              key={slice.index}
              className="chart-slice"
              data-index={slice.index}
              data-value={slice.value}
              data-angle={slice.angle.toFixed(4)}
              d={arcPath(cx, cy, outer, inner, slice.startAngle, slice.endAngle)}
              fill={colorOf(slice.index)}
              stroke="var(--studio-bg)"
              strokeWidth={2}
            />
          ))}
          {card.chartType === "donut" ? (
            <circle
              className="chart-donut-hole"
              cx={cx}
              cy={cy}
              r={inner * 0.9}
              fill="var(--studio-bg)"
            />
          ) : null}
        </>
      ) : (
        <>
          {card.axisTicks.map((tick) => (
            <g key={`grid-${tick.value}`}>
              <line
                className="chart-grid"
                x1={isHorizontal ? tick.x : card.plot.x}
                y1={isHorizontal ? card.plot.y : tick.y}
                x2={isHorizontal ? tick.x : card.plot.x + card.plot.width}
                y2={isHorizontal ? card.plot.y + card.plot.height : tick.y}
                stroke="var(--studio-rule)"
                strokeWidth={1}
              />
              <text
                className="chart-axis-label"
                x={isHorizontal ? tick.x : card.plot.x - 16}
                y={isHorizontal ? card.plot.y + card.plot.height + 34 : tick.y + 7}
                fill="var(--studio-muted)"
                fontSize={22}
                textAnchor={isHorizontal ? "middle" : "end"}
              >
                {tick.label}
              </text>
            </g>
          ))}

          {card.chartType === "line" ? (
            <>
              {card.points.length > 0 ? (
                <polyline
                  className="chart-line"
                  points={card.points
                    .map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`)
                    .join(" ")}
                  fill="none"
                  stroke={card.colors[0] ?? "var(--studio-accent)"}
                  strokeWidth={4}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ) : null}
              {card.points.map((point) => (
                <circle
                  key={point.index}
                  className="chart-point"
                  data-index={point.index}
                  data-value={point.value}
                  cx={point.x}
                  cy={point.y}
                  r={7}
                  fill={colorOf(point.index)}
                />
              ))}
            </>
          ) : (
            card.bars.map((bar) => (
              <rect
                key={bar.index}
                className="chart-bar"
                data-index={bar.index}
                data-value={bar.value}
                data-category={bar.category}
                x={bar.x}
                y={bar.y}
                width={bar.width}
                height={bar.height}
                rx={6}
                fill={colorOf(bar.index)}
              />
            ))
          )}

          {card.labels.map((label, index) => (
            <text
              key={`label-${index}`}
              className="chart-label"
              data-full={label.full}
              x={label.x}
              y={label.y}
              fill="var(--studio-fg)"
              fontSize={24}
              textAnchor={isHorizontal ? "end" : "middle"}
            >
              {label.text}
            </text>
          ))}
        </>
      )}

      {card.legend.map((item) => (
        <g
          key={item.seriesIndex}
          className="chart-legend-item"
          data-index={item.seriesIndex}
          data-row={item.row}
        >
          <rect
            className="chart-legend-swatch"
            x={item.x}
            y={item.y - 10}
            width={18}
            height={18}
            rx={4}
            fill={card.colors[item.seriesIndex] ?? "var(--studio-accent)"}
          />
          <text
            className="chart-legend-label"
            x={item.x + 28}
            y={item.y + 6}
            fill="var(--studio-fg)"
            fontSize={24}
          >
            {item.label}
          </text>
        </g>
      ))}

      {card.source.length > 0 ? (
        <text
          className="chart-source"
          x={PAD_TEXT}
          y={card.height - PAD_TEXT + 8}
          fill="var(--studio-muted)"
          fontSize={22}
        >
          {card.source}
        </text>
      ) : null}
    </svg>
  );
}
