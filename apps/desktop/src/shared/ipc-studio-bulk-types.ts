import type {
  BulkColumnMap,
  BulkManifest,
  BulkRatio,
} from "../../../../packages/core/src/studio/bulk-create.ts";
import type { MediaAssetView } from "../../../../packages/core/src/media/types.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";

export type {
  BulkCardSpec,
  BulkColumnField,
  BulkColumnMap,
  BulkManifest,
  BulkManifestRow,
  BulkRatio,
} from "../../../../packages/core/src/studio/bulk-create.ts";
export {
  BULK_COLUMN_FIELDS,
  BULK_MAX_ROWS,
  BULK_RATIOS,
  parseBulkCsv,
} from "../../../../packages/core/src/studio/bulk-create.ts";

export interface StudioBulkPreviewRequest {
  csv: string;
  map: BulkColumnMap;
  ratio: BulkRatio;
  theme: StudioTheme;
}

export interface StudioBulkPreviewCard {
  index: number;
  row: number;
  title: string;
  byline: string;
  fileName: string;
  width: number;
  height: number;
  html: string;
  pngDataUrl?: string;
}

export interface StudioBulkPreviewResponse {
  ratio: BulkRatio;
  width: number;
  height: number;
  headers: string[];
  cards: StudioBulkPreviewCard[];
  manifest: BulkManifest;
}

export interface StudioBulkExportRequest extends StudioBulkPreviewRequest {
  target?: "zip" | "library";
}

export type StudioBulkExportResponse =
  | {
      cancelled: false;
      target: "zip";
      directory: string;
      zipPath: string;
      fileCount: number;
      rowCount: number;
    }
  | {
      cancelled: false;
      target: "library";
      assets: MediaAssetView[];
      rowCount: number;
    }
  | { cancelled: true };
