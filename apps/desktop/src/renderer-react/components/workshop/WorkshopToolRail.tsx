import { CheckCheck, Download, FileDown, Image, Images } from "lucide-react";
import { useShellStore, type WorkshopDrawer } from "../../app-state.ts";
import { useArticleImportStore } from "../../stores/article-import-store.ts";
import { useCoverStore } from "../../stores/cover-store.ts";
import { useMediaStore } from "../../stores/media-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";

type DrawerKey = Exclude<WorkshopDrawer, null>;

interface RailTool {
  key: DrawerKey;
  label: string;
  icon: typeof Download;
}

const TOOLS: readonly RailTool[] = [
  { key: "export", label: "排版与导出", icon: Download },
  { key: "review", label: "一键审校", icon: CheckCheck },
  { key: "cover", label: "封面制作", icon: Image },
  { key: "media", label: "素材库", icon: Images },
  { key: "import", label: "导入文章", icon: FileDown },
];

export function WorkshopToolRail() {
  const activeDrawer = useShellStore((state) => state.workshopDrawer);
  const toggleWorkshopDrawer = useShellStore((state) => state.toggleWorkshopDrawer);

  const selectTool = (key: DrawerKey) => {
    const opening = activeDrawer !== key;
    if (opening) {
      if (key === "cover") useCoverStore.getState().openPanel(useWorkshopStore.getState().editorTitle);
      else if (key === "media") void useMediaStore.getState().openDrawer();
      else if (key === "import") useArticleImportStore.getState().setOpen(true);
    }
    toggleWorkshopDrawer(key);
  };

  return (
    <nav className="workshop-tool-rail" aria-label="工坊工具">
      {TOOLS.map(({ key, label, icon: Icon }) => {
        const active = activeDrawer === key;
        return (
          <button
            key={key}
            id={`btn-rail-${key}`}
            type="button"
            className={`workshop-tool${active ? " is-active" : ""}`}
            data-workshop-tool={key}
            aria-label={label}
            aria-pressed={active}
            title={label}
            onClick={() => selectTool(key)}
          >
            <Icon aria-hidden="true" size={16} strokeWidth={1.8} />
          </button>
        );
      })}
    </nav>
  );
}
