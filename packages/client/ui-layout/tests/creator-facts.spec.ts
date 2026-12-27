import { expect,it } from 'vitest'
import { proposal } from '../src/client/creator-tools.ts'
import type { Work } from '../src/client/studio-store.ts'

it.each(['潮线离岸 17 米。','取样于 2026.12.27，费用 8.60 元。','汇率变动 2.7%。','地点在西湖断桥。','改为周四下午。'])('E06 keeps %s in a shorter draft', line=>{
  const body='回海边了。'+line+'风很轻。明天再来。'
  const work: Work={id:'private',channel:'小红书',revisions:[{version:1,title:'海',tags:'',reviewed:false,body}]}
  expect(proposal(work,'short').body).toContain(line)
  expect(work.revisions[0]?.body).toBe(body)
})
