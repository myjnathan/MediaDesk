// @vitest-environment node
import { expect, it } from 'vitest'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { studioDraft } from '../src/client/rows/StudioHistory.tsx'

const draft = 'draft' as SessionId
const history = 'history' as SessionId
const workspace: WorkspaceSnapshot = {
  items: [], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null,
}
function sessions(current: SessionId, patch: Partial<SessionSummary> = {}): SessionListState {
  const row = (id: SessionId): SessionSummary => ({
    id, displayTitle: '测试', updatedAt: 1, running: false, blank: id === draft, cwd: '/studio',
    retainedBy: current === id ? { mainView: 1 } : {},
  })
  return {
    ids: [draft, history], phase: 'ready', projectionsBySession: {},
    byId: { [draft]: { ...row(draft), ...patch }, [history]: row(history) },
  }
}

it('limits the return path to the visited blank that still belongs to this catalog and directory', () => {
  const initial = studioDraft(sessions(draft), workspace)
  const next = sessions(history)
  expect(initial?.id).toBe(draft)
  expect(studioDraft(next, workspace)).toBeUndefined()
  expect(studioDraft(next, workspace, initial)).toEqual(initial)
  expect(studioDraft({ ...next, ids: [history] }, workspace, initial)).toBeUndefined()
  expect(studioDraft({ ...next, phase: 'pending' }, workspace, initial)).toBeUndefined()
  expect(studioDraft(next, { ...workspace, archivedSessionIds: [draft] }, initial)).toBeUndefined()
  for (const patch of [{ blank: false }, { origin: 'side' }, { origin: 'subagent' }, { cwd: '/other' }] as const) {
    expect(studioDraft(sessions(history, patch), workspace, initial)).toBeUndefined()
  }
})
