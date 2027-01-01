import { expect, it } from 'vitest'
import {
  RADIO_DISCLAIMER,
  RADIO_HOST_MISSING_NOTICE,
  applyScopedTrackUpdate,
  auditRadioCuts,
  buildRadioRundown,
  defaultRadioTracks,
  formatRadioPackage,
  formatRadioClock,
  type RadioCue,
  type RadioQcSummary,
} from '../src/client/radio-plan.ts'

const cue = (id: string, source: string, start: number, end: number, text: string, speaker = '嘉宾'): RadioCue =>
  ({ id, source, start, end, text, speaker })

const cueList: RadioCue[] = [
  cue('q1', '采访A', 0, 2, '你平时怎么安排拍摄？', '主持人'),
  cue('a1', '采访A', 2.5, 6, '先看光线，再决定构图。', '摄影师'),
  cue('c1', '采访A', 7, 10, '不过不是每次都这样拍。', '摄影师'),
  cue('q2', '采访A', 40, 42, '那遇到下雨呢？', '主持人'),
  cue('a2', '采访A', 42.5, 46, '把设备收好，等雨停再拍。', '摄影师'),
  cue('x1', '采访B', 0, 3, '现场的风很大。', '路人'),
  cue('x2', '采访B', 50, 53, '谢谢大家。', '路人'),
]

it('builds a topic-grouped rundown with intro, transitions, outro and honest host status', () => {
  const rundown = buildRadioRundown('湖畔拍摄课', [cueList[0]!, cueList[1]!, cueList[3]!, cueList[4]!, cueList[5]!])
  expect(rundown.title).toBe('湖畔拍摄课')
  expect(rundown.hostStatus).toBe('missing_host_recording')
  expect(rundown.hostNotice).toBe('主持录音缺失 · 仅交付采访分件与串词')
  expect(rundown.hostNotice).toBe(RADIO_HOST_MISSING_NOTICE)
  expect(rundown.blocks).toHaveLength(3)
  expect(rundown.blocks[0]!.cueIds).toEqual(['q1', 'a1'])
  expect(rundown.blocks[1]!.cueIds).toEqual(['q2', 'a2'])
  expect(rundown.blocks[2]!.source).toBe('采访B')
  expect(rundown.intro).toContain('湖畔拍摄课')
  for (const block of rundown.blocks) expect(block.transition.trim()).not.toBe('')
  expect(rundown.outro.trim()).not.toBe('')
  expect(rundown.runningOrder.map(item => item.cueId)).toEqual(['q1', 'a1', 'q2', 'a2', 'x1'])
  expect(rundown.totalDurationSec).toBeCloseTo(2 + 3.5 + 2 + 3.5 + 3, 5)
  expect(rundown.durationSec).toBeCloseTo(rundown.totalDurationSec, 5)
  expect(rundown.runningOrder.at(-1)!.airEnd).toBeCloseTo(rundown.totalDurationSec, 5)
  expect(rundown.sourceTable.map(row => row.source)).toEqual(['采访A', '采访B'])
  expect(rundown.sourceTable[0]!.cueCount).toBe(4)
  expect(rundown.sourceTable[0]!.speakers).toEqual(['主持人', '摄影师'])
  expect(rundown.disclaimer).toBe(RADIO_DISCLAIMER)
})

it('reports present host recording and applies source licenses without inventing authorization', () => {
  const rundown = buildRadioRundown('湖畔拍摄课', [cueList[0]!, cueList[1]!], {
    hostRecording: true,
    sourceLicenses: { 采访A: 'CC BY-SA 4.0' },
  })
  expect(rundown.hostStatus).toBe('present')
  expect(rundown.hostNotice).toBe('')
  expect(rundown.sourceTable[0]!.license).toBe('CC BY-SA 4.0')
  const unknown = buildRadioRundown('湖畔', [cueList[5]!])
  expect(unknown.sourceTable[0]!.license).toBe('未标注')
  expect(unknown.blocks).toHaveLength(1)
})

it('audits skipped negation, correction and withdrawal neighbours with context', () => {
  const onlyA1 = auditRadioCuts(cueList, ['a1'])
  const negation = onlyA1.find(risk => risk.kind === 'negation')
  expect(negation).toBeTruthy()
  expect(negation!.cueId).toBe('a1')
  expect(negation!.contextCueIds).toContain('c1')
  expect(negation!.message).toMatch(/回听上下文/)
  const cueWithNegation: RadioCue[] = [
    cue('keep', 'S', 0, 2, '我们坚持现场收音。'),
    cue('skip', 'S', 2.5, 5, '不是后期配音，也不是棚里补录。'),
  ]
  expect(auditRadioCuts(cueWithNegation, ['keep']).some(risk => risk.kind === 'negation')).toBe(true)
  const correctionCue: RadioCue[] = [
    cue('keep2', 'S', 0, 2, '大概是下午三点开始。'),
    cue('skip2', 'S', 2.5, 5, '更正一下，是下午四点开始。'),
  ]
  expect(auditRadioCuts(correctionCue, ['keep2']).some(risk => risk.kind === 'correction')).toBe(true)
  const withdrawalCue: RadioCue[] = [
    cue('keep3', 'S', 0, 2, '这句话先存疑。'),
    cue('skip3', 'S', 2.5, 5, '我撤回刚才那句，别播。'),
  ]
  expect(auditRadioCuts(withdrawalCue, ['keep3']).some(risk => risk.kind === 'withdrawal')).toBe(true)
  const complete = auditRadioCuts(cueList, ['q1', 'a1', 'c1'])
  expect(complete.some(risk => ['negation', 'correction', 'withdrawal'].includes(risk.kind))).toBe(false)
})

it('audits orphan questions, orphan answers and unverified speakers', () => {
  const orphanQuestion = auditRadioCuts(cueList, ['q1'])
  expect(orphanQuestion.some(risk => risk.kind === 'orphan_question' && risk.cueId === 'q1')).toBe(true)
  expect(orphanQuestion.find(risk => risk.kind === 'orphan_question')!.contextCueIds).toContain('a1')
  const orphanAnswer = auditRadioCuts(cueList, ['a1'])
  const answerRisk = orphanAnswer.find(risk => risk.kind === 'orphan_answer')
  expect(answerRisk).toBeTruthy()
  expect(answerRisk!.contextCueIds).toContain('q1')
  const anonymous = auditRadioCuts([
    cue('u1', 'S', 0, 2, '没有填写说话人的句子。', ''),
    cue('u2', 'S', 2.5, 5, '说话人待核实的句子。', '待核实'),
  ], ['u1', 'u2'])
  const speakers = anonymous.filter(risk => risk.kind === 'unverified_speaker')
  expect(speakers.map(risk => risk.cueId)).toEqual(['u1', 'u2'])
  expect(speakers.every(risk => risk.message.includes('说话人'))).toBe(true)
  const paired = auditRadioCuts(cueList, ['q1', 'a1', 'q2', 'a2'])
  expect(paired.some(risk => risk.kind === 'orphan_question' || risk.kind === 'orphan_answer')).toBe(false)
})

it('protects locked tracks from batch and auto-balance updates while allowing explicit unlock', () => {
  const tracks = defaultRadioTracks({ hasHost: true, hasAmbience: true, hasMusic: true })
  expect(tracks.map(track => track.id)).toEqual(['interview', 'host', 'ambience', 'music'])
  expect(tracks.every(track => !track.locked)).toBe(true)
  const locked = applyScopedTrackUpdate(tracks, 'music', { locked: true, gainDb: -24 })
  const musicLocked = locked.find(track => track.id === 'music')!
  expect(musicLocked.locked).toBe(true)
  expect(musicLocked.gainDb).toBe(-24)
  const balanced = applyScopedTrackUpdate(locked, 'all', { gainDb: -6, fadeInSec: 1, fadeOutSec: 2 })
  const afterMusic = balanced.find(track => track.id === 'music')!
  expect(afterMusic).toBe(musicLocked)
  expect(balanced.find(track => track.id === 'interview')!.gainDb).toBe(-6)
  expect(balanced.find(track => track.id === 'host')!.fadeInSec).toBe(1)
  const targeted = applyScopedTrackUpdate(locked, 'music', { gainDb: 3, muted: true })
  expect(targeted.find(track => track.id === 'music')).toBe(musicLocked)
  const unlocked = applyScopedTrackUpdate(locked, 'music', { locked: false, gainDb: 3 })
  expect(unlocked.find(track => track.id === 'music')!.locked).toBe(false)
  expect(unlocked.find(track => track.id === 'music')!.gainDb).toBe(-24)
  const clamps = applyScopedTrackUpdate(defaultRadioTracks(), 'interview', { gainDb: 99, fadeOutSec: -4 })
  expect(clamps.find(track => track.id === 'interview')!.gainDb).toBe(24)
  expect(clamps.find(track => track.id === 'interview')!.fadeOutSec).toBe(0)
})

it('formats a program package with transcript, running order, source table, measured QC and disclaimer', () => {
  const rundown = buildRadioRundown('湖畔拍摄课', [cueList[0]!, cueList[1]!], {
    sourceLicenses: { 采访A: 'CC BY-SA 4.0' },
  })
  const qc: RadioQcSummary = {
    passed: true,
    metrics: {
      codec: 'pcm_s24le', sampleRate: 48000, channels: 2, bitsPerSample: 24, bitRate: 1_152_000,
      duration: 5.5, integratedLufs: -14.1, truePeakDbtp: -1.6, lra: 3.2, vocalClarityDb: -8.4,
      silent: false, pumpingDetected: false, pumpingEvents: 0,
    },
    checks: [{ id: 'loudness', label: '集成响度', ok: true, actual: '-14.1 LUFS', expected: '-14 ± 1.0 LUFS', message: '通过' }],
    warnings: ['未检出抽吸'],
    disclaimer: RADIO_DISCLAIMER,
  }
  const pkg = formatRadioPackage(rundown, qc, [
    { source: '采访A', license: 'CC BY-SA 4.0', authorized: true },
  ])
  expect(pkg.transcript).toContain('湖畔拍摄课')
  expect(pkg.transcript).toContain('先看光线')
  expect(pkg.transcript).toContain('主持录音缺失 · 仅交付采访分件与串词')
  expect(pkg.runningOrder).toContain('采访A')
  expect(pkg.sourceTable).toContain('CC BY-SA 4.0')
  expect(pkg.sourceTable).toContain('已授权')
  expect(pkg.qc).toContain('-14.1')
  expect(pkg.qc).toContain('-1.6')
  expect(pkg.qc).toContain('48000')
  expect(pkg.qc).toContain('1–4 kHz')
  expect(pkg.qc).toContain('质检通过')
  expect(pkg.text).toContain(RADIO_DISCLAIMER)
  const noQc = formatRadioPackage(rundown, null, [])
  expect(noQc.qc).toContain('尚未')
  expect(noQc.text).toContain(RADIO_DISCLAIMER)
  expect(formatRadioClock(0)).toBe('00:00')
  expect(formatRadioClock(3725)).toBe('01:02:05')
})
