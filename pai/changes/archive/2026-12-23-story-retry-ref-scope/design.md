# Design: Reference consumption scope

## Snapshot and consumption

- `StoryRetryRequest` gains `refs: StoryRefSnapshot[]` (`{id,text}`). At submission `runStory` snapshots the trimmed goal, original attachment text (16k cap) and each attached ref's ID+text. `generateBilingual` snapshots current refs; `retryStoryGeneration` reuses `pending.localText` and `pending.refs`.
- On success, set state keeps a current ref when no submitted snapshot has the same ID and text; exact `{id,text}` matches are consumed. Fresh flow with unchanged refs behaves as before; refs newly added or same-ID content updated while busy are not deleted. Confirmed retry consumes original A/B snapshots only and keeps B/C newly added or same-ID updated after failure. Empty snapshot consumes none.
- Failure/confirm-required persists `{goal,message,localText?,refs}`. Identity/new-chat resets still discard pending state and refs per existing flow.

## Verification

- Red baseline: retry A→B clears B; A/B→A/B/C clears C; same-ID replacement with new text is cleared; expected pending objects lacked `{id,text}` refs.
- Green target: 3 confirm tests + 9 flow-continuity tests pass; existing Electron smoke confirm path and full verify compare normal success/ref clean behavior.
- Limits: IDs distinguish refs under current store model; if refs are replaced in-place with same id after failure, that id is treated as the submitted ref for consumption. No real model/platform acceptance claimed.
