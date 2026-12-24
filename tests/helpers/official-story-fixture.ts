import type { OfficialStoryCheckedInput, OfficialStoryRuntimeConfig } from "../../apps/desktop/src/main/official-story-checkpoint.ts";
import type { OfficialStoryEditionSession } from "../../apps/desktop/src/main/official-story-edition.ts";
import type { BilingualEdition } from "../../apps/desktop/src/main/story-bilingual.ts";

/** Deterministic official-path seam for storyTools tests; never used by production configuration. */
export function officialStoryFixture(
  edition: BilingualEdition | null,
  generate?: OfficialStoryCheckedInput["generate"],
) {
  let opened = 0;
  let generated = 0;
  let closed = 0;
  const session = {
    send: async () => true,
    snapshot: () => ({ messages: [] }),
    shutdown: async () => { closed += 1; },
  } as unknown as OfficialStoryEditionSession;
  const config = {
    open: async () => { opened += 1; return session; },
    generate: async (openedSession: OfficialStoryEditionSession, input: { goal: string; material: string; signal: AbortSignal }) => {
      generated += 1;
      if (generate) return await generate(openedSession, input);
      if (!edition) throw new Error("missing fixture edition");
      return edition;
    },
  } as OfficialStoryRuntimeConfig;
  return { config, counts: () => ({ opened, generated, closed }) };
}
