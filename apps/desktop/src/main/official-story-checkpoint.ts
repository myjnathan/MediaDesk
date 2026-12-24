import type { StoryCheckpointStore } from "./story-checkpoint.ts";
import type { DshStoryConfig } from "./dsh-story-runner.ts";
import type { BilingualEdition } from "./story-bilingual.ts";
import { generateOfficialStoryEdition, openOfficialStoryEditionSession, type OfficialStoryEditionSession } from "./official-story-edition.ts";

export interface OfficialStoryCheckedInput {
  readonly config: DshStoryConfig;
  readonly goal: string;
  readonly material: string;
  readonly signal: AbortSignal;
  readonly checkpoints: StoryCheckpointStore;
  readonly key: string;
  readonly setOperation: (operation: ReturnType<StoryCheckpointStore["beginOperation"]>) => void;
  readonly setModel: (inFlight: boolean) => void;
  readonly setPhase: (phase: string) => void;
  readonly onActive: () => void;
  readonly onDone: () => void;
  /** Test seam only; production opens the real isolated official session. */
  readonly open?: () => Promise<OfficialStoryEditionSession>;
  readonly generate?: (session: OfficialStoryEditionSession, input: { goal: string; material: string; signal: AbortSignal }) => Promise<BilingualEdition>;
}

export type OfficialStoryRuntimeConfig = DshStoryConfig & Pick<OfficialStoryCheckedInput, "open" | "generate">;

/** Opens before creating a paid-operation pending marker, so setup failures are never reported as unknown billing. */
export async function runOfficialStoryChecked(input: OfficialStoryCheckedInput): Promise<BilingualEdition> {
  input.signal.throwIfAborted();
  input.setPhase("正在通过官方DSH撰写完整双语故事…");
  input.onActive();
  const open = input.open ?? (() => openOfficialStoryEditionSession(input.config));
  const generate = input.generate ?? generateOfficialStoryEdition;
  const session = await open();
  let operation: ReturnType<StoryCheckpointStore["beginOperation"]> | undefined;
  try {
    input.signal.throwIfAborted();
    operation = input.checkpoints.beginOperation(input.key);
    input.setOperation(operation); input.setModel(true);
    const edition = await generate(session, { goal: input.goal, material: input.material, signal: input.signal });
    input.setModel(false);
    input.signal.throwIfAborted();
    if (!input.checkpoints.resolveOperation(input.key, operation)) throw new Error("bilingual-discard");
    input.onDone();
    return edition;
  } finally { await session.shutdown().catch(() => undefined); }
}
