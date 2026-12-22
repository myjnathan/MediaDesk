import { useEffect, useRef } from "react";
import { PenLine } from "lucide-react";
import type { TabId } from "../app-state.ts";
import { LibraryPane } from "../panes/LibraryPane.tsx";
import { SchedulePane } from "../panes/SchedulePane.tsx";
import { SourcesPane } from "../panes/SourcesPane.tsx";
import { BilingualLauncher } from "./BilingualLauncher.tsx";
import { BilingualWorkspace } from "./BilingualWorkspace.tsx";
import { StoryStage } from "./StoryStage.tsx";
import { useBilingualStore } from "./bilingual-store.ts";
import { StudioConversationPane } from "./StudioConversationPane.tsx";
import { StudioSplitter } from "./StudioSplitter.tsx";
import { WebPane } from "./WebPane.tsx";
import { useStudioStore } from "./studio-store.ts";
import type { StoryEngine } from "./use-story-engine.ts";

interface StoryDeskViewProps {
  engine: StoryEngine;
  tab: TabId;
  web: boolean;
  closeWeb: () => void;
  active: boolean;
  finderButtonId: string;
  onOpenFinder(): void;
  onNewWork(): void;
}

export function StoryDeskView({
  engine,
  tab,
  web,
  closeWeb,
  active,
  finderButtonId,
  onOpenFinder,
  onNewWork,
}: StoryDeskViewProps) {
  const {
    story, images, index, select, busy, error, setError, status, goal, setGoal, edit, setEdit,
    attachment, resumeGoal, attempt, initialized, hasWork, need, title, copy, detail, setDetail,
    playing, setPlaying, clipData, reveal, savedId, savedAt, delivery, showDelivery, message,
    locked, player, input,
  } = engine;
  const mode = useStudioStore((state) => state.mode);
  const conversationWidth = useStudioStore((state) => state.conversationWidth);
  const setConversationWidth = useStudioStore((state) => state.setConversationWidth);
  const partnerName = useStudioStore((state) => state.partnerName);
  const layout = useRef<HTMLDivElement>(null);
  const bilingualDoc = useBilingualStore((state) => state.doc);
  useEffect(() => {
    layout.current?.style.setProperty("--conversation-width", String(conversationWidth));
  }, [conversationWidth]);

  return (
    <div className="story-desk">
      <div className="story-layout" ref={layout}>
        <StudioConversationPane
          busy={busy}
          error={error}
          message={message}
          attempt={attempt}
          goal={goal}
          resumeGoal={resumeGoal}
          hasWork={hasWork}
          storyGoal={story.goal}
          edit={edit}
          initialized={initialized}
          attachment={attachment}
          partnerName={partnerName}
          finderButtonId={finderButtonId}
          onOpenFinder={onOpenFinder}
          onNewWork={onNewWork}
          onChangeGoal={setGoal}
          onSubmit={engine.submit}
          onExample={engine.example}
          onStop={engine.stop}
          onClearAttachment={engine.clearAttachment}
          onResume={engine.resume}
          onDiscard={engine.discard}
          onReturnFromError={engine.returnFromError}
        />
        <StudioSplitter width={conversationWidth} onChange={setConversationWidth} />
        <main className="md-workspace">
          <div id="panel-workshop" className="md-workspace-panel" hidden={tab !== "workshop"} role="tabpanel" aria-labelledby="tab-workshop">
            {bilingualDoc ? (
              <BilingualWorkspace />
            ) : !hasWork ? (
              <div className="md-empty">
                <div className="md-empty-art" aria-hidden="true">
                  <PenLine size={26} strokeWidth={1.5} />
                </div>
                <h2>{busy ? "正在制作你的作品" : error ? "这次创作还没完成" : "先从一份作品开始"}</h2>
                <p>{busy || error ? message : "输入一个想法，或在左侧选择建议，封面、内页与发布文案会出现在这里。"}</p>
                <BilingualLauncher />
              </div>
            ) : (
              <StoryStage
                story={story}
                images={images}
                index={index}
                title={title}
                copy={copy}
                need={need}
                mode={mode}
                active={active}
                web={web}
                busy={busy}
                edit={edit}
                detail={detail}
                playing={playing}
                clipData={clipData}
                reveal={reveal}
                savedAt={savedAt}
                delivery={delivery}
                locked={locked}
                savedId={savedId}
                player={player}
                fileInput={input}
                onChangeDetail={setDetail}
                onIndex={select}
                onSetPlaying={setPlaying}
                onSetEdit={setEdit}
                onShowDelivery={showDelivery}
                onSave={engine.save}
                onStatus={status}
                onSetError={setError}
                onMovie={engine.movie}
                onReveal={engine.revealWork}
                onImport={(files) => void engine.importPhotos(files)}
                onMove={engine.movePage}
                onEditCurrent={engine.editCurrent}
                onToggleLock={engine.toggleLock}
                onVideo={engine.restoreVideo}
              />
            )}
            {web && !busy && (
              <WebPane
                visible={tab === "workshop" && active}
                close={closeWeb}
                page={hasWork ? story.pages.map((p) => p.title + "\n" + p.caption).join("\n") : ""}
                cite={attachment ? undefined : (localText, name, reference) => {
                  engine.setAttachment({ localText, name, reference });
                  closeWeb();
                }}
              />
            )}
          </div>
          {tab === "sources" && (
            <section className="md-workspace-pane" id="panel-sources" role="tabpanel" aria-labelledby="tab-sources">
              <SourcesPane attachment={attachment} onClear={engine.clearAttachment} />
            </section>
          )}
          {tab === "today" && (
            <section className="md-workspace-pane" id="panel-today" role="tabpanel" aria-labelledby="tab-today">
              <LibraryPane />
            </section>
          )}
          {tab === "schedule" && (
            <section className="md-workspace-pane" id="panel-schedule" role="tabpanel" aria-labelledby="tab-schedule">
              <SchedulePane />
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
