export interface LibraryMigrationFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface LibraryMigratedWork {
  id: string;
  title: string;
  version: string;
  files: LibraryMigrationFile[];
}

export interface LibraryMigrationFailure {
  item: string;
  reason: string;
}

export interface LibraryMigrationSummary {
  works: number;
  versions: number;
  attachments: number;
  failures: number;
}

export interface LibraryMigrationResult {
  batchId: string;
  status: "completed" | "completed_with_failures" | "failed";
  source: string;
  destination: string | null;
  reportPath: string | null;
  summary: LibraryMigrationSummary;
  works: LibraryMigratedWork[];
  failures: LibraryMigrationFailure[];
  sourceUntouched: boolean;
  recoverable: boolean;
  message: string;
}
