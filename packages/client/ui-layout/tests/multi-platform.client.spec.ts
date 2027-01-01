import { describe, expect, it } from 'vitest'
import {
  MULTI_PLATFORMS, PLATFORM_SUPPORT_MATRIX, addAccount, buildCompositionVariablesHtml, buildDeliveryManifest,
  buildFactMaster, codePointLength, defaultAccounts, derivePlatformEdition, editEdition, emptyMultiPlatformState,
  parseVariantRows, prepareLocalEdition, retryAffectedEditions, serializeVariantRows, setAccountStatus, updateMasterFacts,
  type FactMaster, type MultiPlatform, type MultiPlatformState, type PlatformEdition, type VariantRow,
} from '../src/client/multi-platform.ts'

function masterOf(): FactMaster {
  return buildFactMaster({
    title: '湖畔拍摄课',
    sources: [
      {
        name: 'clipA.mp4', license: 'CC-BY-4.0', kind: 'video',
        cues: [
          { id: 'c1', start: 12, end: 20, speaker: '主持人', text: '今天我们来到湖边，先看光线。' },
          { id: 'c2', source: 'clipA.mp4', start: 70, end: 80, speaker: '摄影师', text: '留白让画面更安静。' },
        ],
      },
      {
        name: 'clipB.mp4', license: 'CC-BY-4.0', kind: 'audio',
        cues: [{ id: 'c3', start: 130, end: 140, speaker: '观众', text: '欢迎提问。' }],
      },
    ],
    cuts: ['c1', 'c2', 'c3'],
    viewpoints: ['留白比堆信息更重要'],
  })
}

function accountFor(state: MultiPlatformState, platform: MultiPlatform, accountId = 'default') {
  const account = state.accounts.find(item => item.platform === platform && item.accountId === accountId)
  if (!account) throw Error('missing account')
  return account
}

function deriveInto(state: MultiPlatformState, platform: MultiPlatform, aspect: '16:9' | '9:16' = '16:9', accountId = 'default'): { state: MultiPlatformState; edition: PlatformEdition } {
  if (!state.master) throw Error('missing master')
  const edition = derivePlatformEdition(state.master, platform, accountFor(state, platform, accountId), aspect)
  return { state: { ...state, editions: [...state.editions, edition] }, edition }
}

function readyState(): MultiPlatformState {
  return { master: masterOf(), accounts: defaultAccounts(), editions: [] }
}

const validRows = (): VariantRow[] => [
  {
    rowId: 'red-16x9', platform: '小红书', accountId: 'default', aspect: '16:9',
    variables: { title: '湖畔现场', badge: '现场', hook: '听一句原话', cta: '关注看完整记录' },
  },
  {
    rowId: 'dy-9x16', platform: '抖音', accountId: 'default', aspect: '9:16',
    variables: { title: '竖屏开场', badge: '精选', hook: '先看这句', cta: '点开看完整版' },
  },
]

describe('M45 support matrix and immutable fact master', () => {
  it('declares an honest, frozen seven-platform support matrix with platformReceived always false', () => {
    expect(Object.isFrozen(PLATFORM_SUPPORT_MATRIX)).toBe(true)
    expect(PLATFORM_SUPPORT_MATRIX).toHaveLength(7)
    expect(PLATFORM_SUPPORT_MATRIX.map(row => row.platform)).toEqual([...MULTI_PLATFORMS])
    expect(new Set(PLATFORM_SUPPORT_MATRIX.map(row => row.platform)).size).toBe(7)
    for (const row of PLATFORM_SUPPORT_MATRIX) {
      expect(Object.isFrozen(row)).toBe(true)
      expect(Object.isFrozen(row.unverifiedGaps)).toBe(true)
      expect(row.localGenerated).toBe(true)
      expect(row.fillableDraft).toBe(row.platform !== '广播')
      expect(row.platformReceived).toBe(false)
      expect(row.unverifiedGaps.length).toBeGreaterThan(0)
    }
    const radio = PLATFORM_SUPPORT_MATRIX.find(row => row.platform === '广播')!
    expect(radio.fillableDraft).toBe(false)
    expect(PLATFORM_SUPPORT_MATRIX.every(row => !row.platformReceived)).toBe(true)
  })

  it('freezes a deterministic versioned fact master with timecodes, speakers, licenses and media manifest', () => {
    const first = masterOf()
    const second = masterOf()
    expect(first.version).toBe(1)
    expect(first.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(first.hash).toBe(second.hash)
    expect(first.title).toBe('湖畔拍摄课')
    expect(first.facts.map(fact => fact.cueId)).toEqual(['c1', 'c2', 'c3'])
    expect(first.facts[0]!).toEqual({
      cueId: 'c1', source: 'clipA.mp4', start: 12, end: 20, speaker: '主持人',
      text: '今天我们来到湖边，先看光线。', license: 'CC-BY-4.0',
    })
    expect(first.facts[2]!.source).toBe('clipB.mp4')
    expect(first.viewpoints).toEqual([{ id: 'vp-1', text: '留白比堆信息更重要' }])
    expect(first.mediaManifest).toEqual([
      { name: 'clipA.mp4', kind: 'video', license: 'CC-BY-4.0' },
      { name: 'clipB.mp4', kind: 'audio', license: 'CC-BY-4.0' },
    ])

    const reordered = buildFactMaster({
      title: '湖畔拍摄课',
      sources: [{ name: 'clipA.mp4', cues: [{ id: 'c1', start: 12, end: 20, text: '甲' }, { id: 'c2', start: 70, end: 80, text: '乙' }] }],
      cuts: ['c2', 'c1'],
      viewpoints: ['新观点'],
    })
    expect(reordered.facts.map(fact => fact.cueId)).toEqual(['c2', 'c1'])
    expect(reordered.facts[0]!.license).toBe('未标注')
    expect(reordered.hash).not.toBe(first.hash)
    expect(reordered.viewpoints).toEqual([{ id: 'vp-1', text: '新观点' }])

    const allCues = buildFactMaster({
      title: '默认全选',
      sources: [{ name: 'clipA.mp4', cues: [{ id: 'c1', start: 12, end: 20, text: '甲' }] }],
      cuts: [],
    })
    expect(allCues.facts).toHaveLength(1)
    expect(allCues.title).toBe('默认全选')

    const duplicated = buildFactMaster({
      title: '重复选段',
      sources: [{ name: 'clipA.mp4', cues: [{ id: 'c1', start: 0, end: 1, text: '甲' }] }],
      cuts: ['c1', 'c1', 'missing'],
    })
    expect(duplicated.facts).toHaveLength(1)
  })
})

describe('M45 native editions for all seven platforms', () => {
  it('derives distinct native copy with honest draft bindings for every platform', () => {
    const master = masterOf()
    const account = { accountId: 'default', accountName: '小红书 默认账号' }
    const red = derivePlatformEdition(master, '小红书', account, '16:9')
    expect(red).toMatchObject({
      masterVersion: 1, masterHash: master.hash, platform: '小红书', accountId: 'default',
      accountName: '小红书 默认账号', aspect: '16:9', editionVersion: 1, status: 'draft', platformReceived: false,
    })
    expect(red.id).toMatch(/^ed-[0-9a-f]{12}$/)
    expect(red.body).toContain('01 ｜ 00:12 ｜ 主持人：今天我们来到湖边，先看光线。')
    expect(red.body).toContain('作者观点：\n- 留白比堆信息更重要')
    expect(red.tags).toContain('#活动现场')
    expect(red.mediaOrder).toEqual(['clipA.mp4', 'clipB.mp4'])
    expect(red.mediaOrder).not.toBe(master.mediaManifest)

    const douyin = derivePlatformEdition(master, '抖音', account, '9:16')
    expect(douyin.title).toContain('现场速看')
    expect(douyin.body).toContain('开场就来一句：今天我们来到湖边，先看光线。')
    expect(douyin.body).toContain('▸ 摄影师：留白让画面更安静。')
    expect(douyin.body).toContain('评论区聊聊')
    expect(douyin.aspect).toBe('9:16')

    const wechat = derivePlatformEdition(master, '公众号', account, '16:9')
    expect(wechat.title).toBe('湖畔拍摄课')
    expect(wechat.body).toContain('# 湖畔拍摄课')
    expect(wechat.body).toContain('## 现场原话')
    expect(wechat.body).toContain('> 主持人：今天我们来到湖边，先看光线。')
    expect(wechat.body).toContain('（00:12–00:20 · 来源 clipA.mp4 · 许可 CC-BY-4.0）')
    expect(wechat.body).toContain('## 作者观点')
    expect(wechat.body).toContain('## 来源与许可')
    expect(wechat.body).toContain('clipB.mp4 · CC-BY-4.0')

    const channels = derivePlatformEdition(master, '视频号', account, '16:9')
    expect(channels.title).toContain('现场对谈')
    expect(channels.body).toContain('今天想和你聊聊「湖畔拍摄课」。')
    expect(channels.body).toContain('“今天我们来到湖边，先看光线。”——主持人')
    expect(channels.body).toContain('评论区说说')

    const bilibili = derivePlatformEdition(master, '哔哩哔哩', account, '16:9')
    expect(bilibili.title).toContain('完整时间码')
    expect(bilibili.body).toContain('收录 3 段现场原话')
    expect(bilibili.body).toContain('## 时间码章节')
    expect(bilibili.body).toContain('00:12 今天我们来到湖边')
    expect(bilibili.body).toContain('01:10 留白让画面更安静')
    expect(bilibili.body).toContain('02:10 欢迎提问')

    const x = derivePlatformEdition(master, 'X 英文', account, '16:9')
    expect(codePointLength([x.title, x.body, x.tags].filter(Boolean).join('\n'))).toBeLessThanOrEqual(280)
    expect(x.title).toContain('live notes')
    expect(x.tags).toBe('#LiveNotes #OnSite')

    const radio = derivePlatformEdition(master, '广播', account, '16:9')
    expect(radio.title).toContain('广播完整串词')
    expect(radio.body).toContain('【广播完整串词】')
    expect(radio.body).toContain('[00:12–00:20] 主持人：今天我们来到湖边，先看光线。')
    expect(radio.body).toContain('【说话人与来源许可表】')
    expect(radio.body).toContain('主持人 ｜ 来源 clipA.mp4 ｜ 许可 CC-BY-4.0')
    expect(radio.body).toContain('摄影师 ｜ 来源 clipA.mp4 ｜ 许可 CC-BY-4.0')
    expect(radio.body).toContain('素材 clipB.mp4 ｜ 许可 CC-BY-4.0')

    const ids = new Set(MULTI_PLATFORMS.map(platform => derivePlatformEdition(master, platform, account, '16:9').id))
    expect(ids.size).toBe(7)
    const samePlatformOtherAspect = derivePlatformEdition(master, '小红书', account, '9:16')
    expect(samePlatformOtherAspect.id).not.toBe(red.id)

    expect(() => derivePlatformEdition(master, '微博' as MultiPlatform, account, '16:9')).toThrow(/平台/)
    expect(() => derivePlatformEdition(master, '小红书', account, '4:3' as '16:9')).toThrow(/画幅/)
  })

  it('keeps X 英文 derivations within 280 code points even with long titles and quotes', () => {
    const master = buildFactMaster({
      title: '非常长的活动现场标题'.repeat(8),
      sources: [{
        name: 'long.mp4',
        cues: [{ id: 'c1', start: 0, end: 5, speaker: '主持人', text: '很长的一段现场原话'.repeat(20) }],
      }],
      cuts: ['c1'],
      viewpoints: ['很长的作者观点'.repeat(10)],
    })
    const x = derivePlatformEdition(master, 'X 英文', { accountId: 'default', accountName: 'X' }, '16:9')
    expect(codePointLength([x.title, x.body, x.tags].filter(Boolean).join('\n'))).toBeLessThanOrEqual(280)
  })
})

describe('M45 master updates, edition edits and account isolation', () => {
  it('bumps master version/hash, marks only old preparations stale and preserves edited edition bodies', () => {
    let state = readyState()
    const derivedA = deriveInto(state, '小红书')
    state = derivedA.state
    const derivedB = deriveInto(state, '抖音')
    state = derivedB.state
    const editionA = derivedA.edition
    const editionB = derivedB.edition
    const masterBefore = state.master!

    state = editEdition(state, editionA.id, { body: '作者手改正文，绝不能被母版覆盖。' })
    state = prepareLocalEdition(state, editionA.id, 'default')
    expect(state.editions.find(item => item.id === editionA.id)!.status).toBe('prepared_local')

    const updated = updateMasterFacts(state, {
      title: '湖畔拍摄课（修订）',
      viewpoints: ['新观点：先听后剪'],
      facts: masterBefore.facts.map(fact => ({ ...fact, text: fact.text + '（已校对）' })),
    })
    expect(updated.master!.version).toBe(2)
    expect(updated.master!.hash).not.toBe(masterBefore.hash)
    expect(updated.master!.title).toBe('湖畔拍摄课（修订）')
    expect(updated.master!.viewpoints).toEqual([{ id: 'vp-1', text: '新观点：先听后剪' }])
    expect(updated.master!.facts[0]!.text).toContain('（已校对）')
    expect(masterBefore.version).toBe(1)
    expect(masterBefore.facts[0]!.text).not.toContain('（已校对）')

    const afterA = updated.editions.find(item => item.id === editionA.id)!
    expect(afterA.status).toBe('stale')
    expect(afterA.staleReason).toBe('master_updated')
    expect(afterA.body).toBe('作者手改正文，绝不能被母版覆盖。')
    expect(afterA.title).toBe(editionA.title)
    expect(afterA.masterHash).toBe(masterBefore.hash)

    const afterB = updated.editions.find(item => item.id === editionB.id)!
    expect(afterB).toEqual(editionB)
    expect(afterB.status).toBe('draft')

    expect(() => updateMasterFacts({ ...updated, master: null }, { title: 'x' })).toThrow(/母版/)
  })

  it('edits one edition in isolation, bumps only its version and marks only its preparation stale', () => {
    let state = readyState()
    const red = deriveInto(state, '小红书')
    state = red.state
    const douyin = deriveInto(state, '抖音')
    state = douyin.state
    state = prepareLocalEdition(state, red.edition.id, 'default')
    state = prepareLocalEdition(state, douyin.edition.id, 'default')
    const masterHash = state.master!.hash
    const redBefore = state.editions.find(item => item.id === red.edition.id)!
    const siblingBefore = JSON.parse(JSON.stringify(state.editions.find(item => item.id === douyin.edition.id)!)) as PlatformEdition

    const edited = editEdition(state, red.edition.id, {
      title: '改过的标题', body: '改过的正文', tags: '#改过', mediaOrder: ['clipB.mp4', 'clipA.mp4'],
    })
    expect(edited.master).toBe(state.master)
    expect(edited.master!.hash).toBe(masterHash)
    const redAfter = edited.editions.find(item => item.id === red.edition.id)!
    expect(redAfter.editionVersion).toBe(redBefore.editionVersion + 1)
    expect(redAfter.title).toBe('改过的标题')
    expect(redAfter.body).toBe('改过的正文')
    expect(redAfter.tags).toBe('#改过')
    expect(redAfter.mediaOrder).toEqual(['clipB.mp4', 'clipA.mp4'])
    expect(redAfter.status).toBe('stale')
    expect(redAfter.staleReason).toBe('edition_modified')
    expect(redBefore.status).toBe('prepared_local')
    expect(redBefore.title).not.toBe('改过的标题')

    const siblingAfter = edited.editions.find(item => item.id === douyin.edition.id)
    expect(siblingAfter).toEqual(siblingBefore)
    expect(siblingAfter).toBe(state.editions.find(item => item.id === douyin.edition.id))

    const draftOnly = editEdition(edited, douyin.edition.id, { title: '草稿改标题' })
    const draftAfter = draftOnly.editions.find(item => item.id === douyin.edition.id)!
    expect(draftAfter.status).toBe('stale')
    expect(draftAfter.staleReason).toBe('edition_modified')
    expect(draftAfter.editionVersion).toBe(siblingBefore.editionVersion + 1)
    expect(draftOnly.editions.find(item => item.id === red.edition.id)).toEqual(redAfter)
    expect(() => editEdition(state, 'missing', { title: 'x' })).toThrow(/派生稿/)
  })

  it('pauses and restores only the exact platform and account editions', () => {
    let state = readyState()
    state = addAccount(state, { platform: '小红书', accountId: 'brand', accountName: '品牌号' })
    const redDefault = deriveInto(state, '小红书', '16:9', 'default')
    state = redDefault.state
    const redBrand = deriveInto(state, '小红书', '16:9', 'brand')
    state = redBrand.state
    const douyin = deriveInto(state, '抖音', '16:9', 'default')
    state = douyin.state
    state = prepareLocalEdition(state, redDefault.edition.id, 'default')
    state = prepareLocalEdition(state, redBrand.edition.id, 'brand')
    state = prepareLocalEdition(state, douyin.edition.id, 'default')
    const brandBefore = state.editions.find(item => item.id === redBrand.edition.id)
    const douyinBefore = state.editions.find(item => item.id === douyin.edition.id)
    const brandAccountBefore = state.accounts.find(item => item.platform === '小红书' && item.accountId === 'brand')

    const expired = setAccountStatus(state, '小红书', 'default', 'expired')
    const expiredDefault = expired.editions.find(item => item.id === redDefault.edition.id)!
    expect(expiredDefault.status).toBe('paused_expired')
    expect(expired.editions.find(item => item.id === redBrand.edition.id)).toBe(brandBefore)
    expect(expired.editions.find(item => item.id === douyin.edition.id)).toBe(douyinBefore)
    expect(expired.accounts.find(item => item.platform === '小红书' && item.accountId === 'default')!.status).toBe('expired')
    expect(expired.accounts.find(item => item.platform === '小红书' && item.accountId === 'brand')).toBe(brandAccountBefore)
    expect(expired.accounts.find(item => item.platform === '抖音' && item.accountId === 'default')!.status).toBe('active')

    const restored = setAccountStatus(expired, '小红书', 'default', 'active')
    const restoredDefault = restored.editions.find(item => item.id === redDefault.edition.id)!
    expect(restoredDefault.status).toBe('draft')
    expect(restoredDefault.staleReason).toBeUndefined()
    expect(restored.editions.find(item => item.id === redBrand.edition.id)).toBe(brandBefore)
    expect(restored.editions.find(item => item.id === douyin.edition.id)).toBe(douyinBefore)

    let editedDuringPause = setAccountStatus(state, '小红书', 'default', 'expired')
    editedDuringPause = editEdition(editedDuringPause, redDefault.edition.id, { body: '暂停期间改稿' })
    const pausedEdited = editedDuringPause.editions.find(item => item.id === redDefault.edition.id)!
    expect(pausedEdited.status).toBe('paused_expired')
    expect(pausedEdited.editionVersion).toBe(2)
    const restoredStale = setAccountStatus(editedDuringPause, '小红书', 'default', 'active')
    const staleEdition = restoredStale.editions.find(item => item.id === redDefault.edition.id)!
    expect(staleEdition.status).toBe('stale')
    expect(staleEdition.staleReason).toBe('edition_modified')
    expect(staleEdition.body).toBe('暂停期间改稿')

    let pausedForMaster = setAccountStatus(state, '小红书', 'default', 'expired')
    pausedForMaster = updateMasterFacts(pausedForMaster, { viewpoints: ['暂停期间更新母版'] })
    expect(pausedForMaster.editions.find(item => item.id === redDefault.edition.id)!.status).toBe('paused_expired')
    const restoredMaster = setAccountStatus(pausedForMaster, '小红书', 'default', 'active')
    const masterStale = restoredMaster.editions.find(item => item.id === redDefault.edition.id)!
    expect(masterStale.status).toBe('stale')
    expect(masterStale.staleReason).toBe('master_updated')

    expect(() => setAccountStatus(state, '视频号', 'missing', 'expired')).toThrow(/账号/)
  })
})

describe('M45 local preparation and targeted retry', () => {
  it('rejects mismatched accounts, expired accounts and over-limit X posts, stopping at prepared_local', () => {
    let state = readyState()
    state = addAccount(state, { platform: '小红书', accountId: 'brand', accountName: '品牌号' })
    const red = deriveInto(state, '小红书')
    state = red.state
    const x = deriveInto(state, 'X 英文')
    state = x.state

    expect(() => prepareLocalEdition(state, red.edition.id, 'brand')).toThrow(/account_mismatch/)
    expect(() => prepareLocalEdition(state, red.edition.id, '')).toThrow(/account_mismatch/)
    expect(() => prepareLocalEdition(state, 'missing', 'default')).toThrow(/派生稿/)

    const prepared = prepareLocalEdition(state, red.edition.id, 'default')
    const target = prepared.editions.find(item => item.id === red.edition.id)!
    expect(target.status).toBe('prepared_local')
    expect(target.platformReceived).toBe(false)
    expect(target.staleReason).toBeUndefined()
    expect(target.preparation).toEqual({
      masterHash: state.master!.hash, masterVersion: 1, editionVersion: target.editionVersion, accountId: 'default',
    })
    expect(target.preparation!.editionVersion).toBe(1)
    expect(prepared.master).toBe(state.master)

    const expired = setAccountStatus(state, '小红书', 'default', 'expired')
    expect(() => prepareLocalEdition(expired, red.edition.id, 'default')).toThrow(/过期/)

    const longX = editEdition(state, x.edition.id, { title: 'Long title', body: '很长的正文'.repeat(80), tags: '#Live' })
    expect(() => prepareLocalEdition(longX, x.edition.id, 'default')).toThrow(/280/)

    const okX = editEdition(state, x.edition.id, { title: 'Short', body: 'brief', tags: '#Live' })
    const preparedX = prepareLocalEdition(okX, x.edition.id, 'default')
    expect(preparedX.editions.find(item => item.id === x.edition.id)!.status).toBe('prepared_local')
    expect(preparedX.editions.find(item => item.id === x.edition.id)!.platformReceived).toBe(false)

    const emptyTitle = editEdition(state, red.edition.id, { title: '   ' })
    expect(() => prepareLocalEdition(emptyTitle, red.edition.id, 'default')).toThrow(/标题/)

    const staleThenPrepared = prepareLocalEdition(
      editedAfterPrepare(state, red.edition.id),
      red.edition.id, 'default',
    )
    const rebut = staleThenPrepared.editions.find(item => item.id === red.edition.id)!
    expect(rebut.status).toBe('prepared_local')
    expect(rebut.editionVersion).toBe(2)
    expect(rebut.preparation!.editionVersion).toBe(2)
  })

  it('retries only stale or failed verified edits, leaving unaffected prepared, paused and draft editions untouched', () => {
    let state = readyState()
    state = addAccount(state, { platform: '抖音', accountId: 'brand', accountName: '品牌号' })
    const red = deriveInto(state, '小红书')
    state = red.state
    const douyin = deriveInto(state, '抖音')
    state = douyin.state
    const x = deriveInto(state, 'X 英文')
    state = x.state
    state = prepareLocalEdition(state, red.edition.id, 'default')
    state = prepareLocalEdition(state, douyin.edition.id, 'default')
    state = editEdition(state, red.edition.id, { body: '改后需要重试' })
    expect(state.editions.find(item => item.id === red.edition.id)!.status).toBe('stale')
    state = updateMasterFacts(state, { viewpoints: ['新观点'] })
    state = setAccountStatus(state, '抖音', 'default', 'expired')
    const douyinPaused = state.editions.find(item => item.id === douyin.edition.id)!
    expect(douyinPaused.status).toBe('paused_expired')
    const xBefore = state.editions.find(item => item.id === x.edition.id)!
    expect(xBefore.status).toBe('draft')

    const unaffected = retryAffectedEditions(state, [{ platform: '小红书', accountId: 'default' }])
    const redRetried = unaffected.editions.find(item => item.id === red.edition.id)!
    expect(redRetried.status).toBe('prepared_local')
    expect(redRetried.staleReason).toBeUndefined()
    expect(redRetried.body).toBe('改后需要重试')
    expect(redRetried.masterHash).toBe(state.master!.hash)
    expect(redRetried.masterVersion).toBe(2)
    expect(redRetried.preparation).toMatchObject({
      masterHash: state.master!.hash, masterVersion: 2, editionVersion: redRetried.editionVersion, accountId: 'default',
    })
    expect(unaffected.editions.find(item => item.id === douyin.edition.id)).toBe(douyinPaused)
    expect(unaffected.editions.find(item => item.id === x.edition.id)).toBe(xBefore)

    const noneVerified = retryAffectedEditions(state, [])
    expect(noneVerified.editions.find(item => item.id === red.edition.id)!.status).toBe('stale')

    const wrongAccount = retryAffectedEditions(state, [{ platform: '小红书', accountId: 'brand' }])
    expect(wrongAccount.editions.find(item => item.id === red.edition.id)!.status).toBe('stale')

    const expiredVerified = retryAffectedEditions(state, [{ platform: '抖音', accountId: 'default' }])
    expect(expiredVerified.editions.find(item => item.id === douyin.edition.id)).toBe(douyinPaused)

    const failedState: MultiPlatformState = {
      ...state,
      editions: state.editions.map(item => item.id === x.edition.id
        ? { ...item, status: 'failed' as const }
        : item),
    }
    const failedVerified = retryAffectedEditions(failedState, [{ platform: 'X 英文', accountId: 'default' }])
    expect(failedVerified.editions.find(item => item.id === x.edition.id)!.status).toBe('prepared_local')

    const hugeX = editEdition(failedState, x.edition.id, { body: '长正文'.repeat(120) })
    const failedAgain = { ...hugeX, editions: hugeX.editions.map(item => item.id === x.edition.id ? { ...item, status: 'failed' as const } : item) }
    const stillFailed = retryAffectedEditions(failedAgain, [{ platform: 'X 英文', accountId: 'default' }])
    expect(stillFailed.editions.find(item => item.id === x.edition.id)!.status).toBe('failed')
  })

  it('adds accounts with duplicate and empty identifier rejection', () => {
    const state = emptyMultiPlatformState()
    expect(state.master).toBeNull()
    expect(state.accounts).toHaveLength(7)
    const added = addAccount(state, { platform: '公众号', accountId: ' studio ', accountName: '工作室' })
    expect(added.accounts.at(-1)).toEqual({
      platform: '公众号', accountId: 'studio', accountName: '工作室', status: 'active',
    })
    expect(() => addAccount(added, { platform: '公众号', accountId: 'studio', accountName: '重复' })).toThrow(/同名/)
    expect(() => addAccount(added, { platform: '公众号', accountId: '   ', accountName: '空' })).toThrow(/账号标识/)
  })
})

function editedAfterPrepare(state: MultiPlatformState, editionId: string): MultiPlatformState {
  return editEdition(state, editionId, { body: '再次改稿' })
}

describe('M45 rows.json and data-composition-variables', () => {
  it('parses and serializes variant rows strictly and rejects invalid rows', () => {
    const rows = validRows()
    const row0 = rows[0]!
    const text = serializeVariantRows(rows)
    expect(parseVariantRows(text)).toEqual(rows)
    expect(parseVariantRows(JSON.stringify(rows))).toEqual(rows)

    expect(() => parseVariantRows('{bad')).toThrow(/JSON/)
    expect(() => parseVariantRows('{}')).toThrow(/数组/)
    expect(() => parseVariantRows('[]')).toThrow(/1 至 8/)
    const nineRows = Array.from({ length: 9 }, (_, index) => ({ ...row0, rowId: 'r' + String(index) }))
    expect(() => parseVariantRows(JSON.stringify(nineRows))).toThrow(/1 至 8/)
    expect(() => parseVariantRows(JSON.stringify([row0, row0]))).toThrow(/重复的 rowId/)
    expect(() => parseVariantRows(JSON.stringify([{ ...row0, aspect: '4:3' }]))).toThrow(/画幅/)
    expect(() => parseVariantRows(JSON.stringify([{ ...row0, platform: '微博' }]))).toThrow(/平台/)
    expect(() => parseVariantRows(JSON.stringify([{ ...row0, extra: 1 }]))).toThrow(/未知字段/)
    expect(() => parseVariantRows(JSON.stringify([{ ...row0, variables: { ...row0.variables, title: '  ' } }]))).toThrow(/标题/)
    expect(() => parseVariantRows(JSON.stringify([{ ...row0, variables: { title: 't', badge: 'b', hook: 'h' } }]))).toThrow(/不完整/)
    expect(() => parseVariantRows(JSON.stringify([{ ...row0, variables: { ...row0.variables, extra: 'x' } }]))).toThrow(/未知字段/)
    expect(() => parseVariantRows(JSON.stringify([{ ...row0, rowId: '   ' }]))).toThrow(/rowId/)
    expect(() => parseVariantRows(JSON.stringify([{ ...row0, accountId: '' }]))).toThrow(/accountId/)
    expect(() => parseVariantRows(JSON.stringify([{ ...row0, burnOverlay: 'yes' }]))).toThrow(/burnOverlay/)
    expect(() => parseVariantRows(JSON.stringify([{
      ...row0, platform: 'X 英文',
      variables: { title: 'a'.repeat(200), badge: '', hook: 'h'.repeat(100), cta: '' },
    }]))).toThrow(/280/)

    const exact280: VariantRow = {
      ...row0, platform: 'X 英文',
      variables: { title: '中'.repeat(280), badge: '', hook: '', cta: '' },
    }
    expect(parseVariantRows(JSON.stringify([exact280]))).toEqual([exact280])
    expect(serializeVariantRows([exact280])).toContain('中'.repeat(280))
    expect(() => serializeVariantRows([{ ...row0, aspect: '1:1' as '16:9' }])).toThrow(/画幅/)
  })

  it('builds a path-free data-composition-variables snippet with escaping', () => {
    const master = masterOf()
    const rows: VariantRow[] = [
      {
        rowId: 'row-1', platform: '小红书', accountId: 'default', aspect: '16:9',
        variables: { title: '标题 "A" & <B>', badge: '现场', hook: '钩子', cta: '行动' },
      },
      {
        rowId: 'row-2', platform: '抖音', accountId: 'default', aspect: '9:16',
        variables: { title: '竖屏', badge: '精选', hook: '先看', cta: '点开' }, burnOverlay: false,
      },
    ]
    const html = buildCompositionVariablesHtml(master, rows)
    expect(html).toContain('data-composition-variables="')
    expect(html).toContain('&quot;')
    expect(html).toContain('&amp;')
    expect(html).toContain('&lt;B&gt;')
    expect(html).toContain(master.hash)
    expect(html).toContain('row-1')
    expect(html).toContain('row-2')
    expect(html).toContain('多端变体组合变量')
    expect(html).not.toContain('/Users/')
    expect(html).not.toContain('file://')
    expect(html).not.toContain('clipA.mp4')
    expect(() => buildCompositionVariablesHtml(master, [])).toThrow(/1 至 8/)
  })

  it('builds a portable delivery manifest with honest pre-publish status and no absolute paths', () => {
    let state = readyState()
    const red = deriveInto(state, '小红书', '16:9', 'default')
    state = red.state
    state = prepareLocalEdition(state, red.edition.id, 'default')
    state = editEdition(state, red.edition.id, { mediaOrder: ['/Users/beansmac/Movies/clipA.mp4', 'clipB.mp4'] })
    type ManifestShape = {
      format: string
      version: number
      disclaimer: string
      master: { version: number; hash: string; facts: unknown[] }
      supportMatrix: { platformReceived: boolean }[]
      accounts: unknown[]
      editions: {
        platform: string
        accountId: string
        status: string
        staleReason?: string
        platformReceived: boolean
        mediaOrder: string[]
      }[]
    }
    const manifest = JSON.parse(buildDeliveryManifest(state)) as ManifestShape
    expect(manifest.format).toBe('alca-delivery-manifest.json')
    expect(manifest.version).toBe(1)
    expect(manifest.disclaimer).toContain('默认止于发布前')
    expect(manifest.disclaimer).toContain('未执行真实上传与发布')
    expect(manifest.master.version).toBe(1)
    expect(manifest.master.hash).toBe(state.master!.hash)
    expect(manifest.master.facts).toHaveLength(3)
    expect(manifest.supportMatrix).toHaveLength(7)
    expect(manifest.supportMatrix.every(row => !row.platformReceived)).toBe(true)
    expect(manifest.accounts).toHaveLength(7)
    expect(manifest.editions).toHaveLength(1)
    const edition0 = manifest.editions[0]!
    expect(edition0).toMatchObject({
      platform: '小红书', accountId: 'default', status: 'stale', staleReason: 'edition_modified', platformReceived: false,
    })
    expect(edition0.mediaOrder).toEqual(['clipA.mp4', 'clipB.mp4'])
    const text = buildDeliveryManifest(state)
    expect(text).not.toContain('/Users/')
    expect(text).not.toContain('beansmac')
    expect(text).not.toContain('blob:')
  })
})
