import type { TabId } from "../app-state.ts";
import { StoryDeskView } from "./StoryDeskView.tsx";
import { useStoryEngine } from "./use-story-engine.ts";
import "./story.css";

export function StoryDesk({
  tab,
  web,
  closeWeb,
  active,
  reset,
  working,
}: {
  tab: TabId;
  web: boolean;
  closeWeb: () => void;
  active: boolean;
  reset: number;
  working: (b: boolean) => void;
}) {
  const engine = useStoryEngine({ active, web, reset, working });
  return <StoryDeskView engine={engine} tab={tab} web={web} closeWeb={closeWeb} active={active} />;
}
