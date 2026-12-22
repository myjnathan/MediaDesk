export interface SourceMemory {
  mode: "all" | "wiki" | "folders" | "access";
  query: string;
  browse: { folderId: string; relPath: string } | null;
  file: { folderId: string; relPath: string } | null;
  topicId: string | null;
  selectedAccessId: string | null;
}

const DEFAULT_MEMORY: SourceMemory = {
  mode: "all",
  query: "",
  browse: null,
  file: null,
  topicId: null,
  selectedAccessId: null,
};

let memory: SourceMemory = { ...DEFAULT_MEMORY };

export function readSourceMemory(): SourceMemory {
  return memory;
}

export function writeSourceMemory(patch: Partial<SourceMemory>): void {
  memory = { ...memory, ...patch };
}

export function resetSourceMemory(): void {
  memory = { ...DEFAULT_MEMORY };
}
