import {
  Download,
  FileText,
  Image,
  Images,
  Layers,
  LayoutGrid,
  MonitorSmartphone,
  Plug,
  Table2,
  Workflow,
} from "lucide-react";
import { useArticleImportStore } from "../../stores/article-import-store.ts";
import { useBulkCreateStore } from "../../stores/bulk-create-store.ts";
import { useCollageStore } from "../../stores/collage-store.ts";
import { useCoverStore } from "../../stores/cover-store.ts";
import { useDraftLibraryStore } from "../../stores/draft-library-store.ts";
import { useMcpStore } from "../../stores/mcp-store.ts";
import { useMediaStore } from "../../stores/media-store.ts";
import { useMockupStore } from "../../stores/mockup-store.ts";
import { useTypographyStore } from "../../stores/typography-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";

interface Tool {
  key: string;
  label: string;
  icon: typeof Table2;
  run(): void;
}

function revealAutomation(): void {
  document.getElementById("automation-panel")?.scrollIntoView({ block: "start" });
}

const TOOLS: readonly Tool[] = [
  {
    key: "drafts",
    label: "草稿总表",
    icon: Table2,
    run: () => useDraftLibraryStore.getState().setOpen(true),
  },
  {
    key: "media",
    label: "素材库",
    icon: Images,
    run: () => useMediaStore.getState().openDrawer(),
  },
  {
    key: "cover",
    label: "封面",
    icon: Image,
    run: () => useCoverStore.getState().openPanel(useWorkshopStore.getState().editorTitle),
  },
  {
    key: "collage",
    label: "拼版",
    icon: LayoutGrid,
    run: () => useCollageStore.getState().openPanel(),
  },
  {
    key: "mockup",
    label: "样机",
    icon: MonitorSmartphone,
    run: () => useMockupStore.getState().openPanel(),
  },
  {
    key: "article",
    label: "导入文章",
    icon: FileText,
    run: () => useArticleImportStore.getState().setOpen(true),
  },
  {
    key: "bulk",
    label: "批量生成",
    icon: Layers,
    run: () => useBulkCreateStore.getState().openPanel(),
  },
  {
    key: "mcp",
    label: "MCP",
    icon: Plug,
    run: () => void useMcpStore.getState().openDrawer(),
  },
  {
    key: "automation",
    label: "自动化",
    icon: Workflow,
    run: revealAutomation,
  },
  {
    key: "export",
    label: "排版导出",
    icon: Download,
    run: () => useTypographyStore.getState().toggle(),
  },
];

export function WorkshopToolRail() {
  return (
    <nav className="workshop-tool-rail" aria-label="工坊工具">
      {TOOLS.map(({ key, label, icon: Icon, run }) => (
        <button
          key={key}
          type="button"
          className="workshop-tool"
          data-workshop-tool={key}
          aria-label={label}
          title={label}
          onClick={run}
        >
          <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
        </button>
      ))}
    </nav>
  );
}
