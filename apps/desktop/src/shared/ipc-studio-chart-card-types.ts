import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type {
  ChartAxisTick,
  ChartBar,
  ChartDatum,
  ChartLabel,
  ChartLegendItem,
  ChartNumberFormat,
  ChartPoint,
  ChartRatio,
  ChartSlice,
  ChartType,
} from "../../../../packages/core/src/studio/chart-card.ts";
import type { MediaAssetView } from "../../../../packages/core/src/media/types.ts";

export type {
  ChartAxisTick,
  ChartBar,
  ChartDatum,
  ChartLabel,
  ChartLegendItem,
  ChartNumberFormat,
  ChartPoint,
  ChartRatio,
  ChartSlice,
  ChartType,
};

export {
  CHART_RATIOS,
  CHART_TYPES,
  CHART_TYPE_LABELS,
} from "../../../../packages/core/src/studio/chart-card.ts";

export interface StudioChartCardOptions {
  data: string;
  chartType: ChartType;
  ratio: ChartRatio;
  theme: StudioTheme;
  title?: string;
  subtitle?: string;
  source?: string;
  format?: Partial<ChartNumberFormat>;
  draftId?: string;
}

export type StudioChartCardRenderRequest = StudioChartCardOptions;

export interface StudioChartCardRenderResponse {
  width: number;
  height: number;
  chartType: ChartType;
  ratio: ChartRatio;
  theme: StudioTheme;
  title: string;
  subtitle: string;
  source: string;
  total: number;
  data: ChartDatum[];
  plot: { x: number; y: number; width: number; height: number };
  axisTicks: ChartAxisTick[];
  bars: ChartBar[];
  points: ChartPoint[];
  slices: ChartSlice[];
  legend: ChartLegendItem[];
  labels: ChartLabel[];
  colors: string[];
  html: string;
  svg: string;
  pngDataUrl?: string;
}

export type StudioChartCardSaveRequest = StudioChartCardOptions;

export interface StudioChartCardSaveResponse {
  asset: MediaAssetView;
  deduped: boolean;
}
