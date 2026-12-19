export interface CreatorState {
  skills: Array<{
    id: string;
    name: string;
    description: string;
    enabled: boolean;
    builtin: boolean;
    source: string;
    body: string;
  }>;
  memoryEnabled: boolean;
  memories: Array<{ id: string; kind: string; text: string; at: string; expired?: string }>;
  searchMode: "auto" | "off" | "on";
  searchProvider: "deepseek" | "wiki" | "brave";
  hasKey: boolean;
}
