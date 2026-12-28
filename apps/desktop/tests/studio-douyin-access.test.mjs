/** Offline only. Nothing here opens the OS credential store or calls a website. */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {verifyDouyin} from '../src/studio-douyin.ts'
const grant = {client_key:'app', refresh_token:'fixture-refresh',open_id:'one'}
const mock = data => Response.json({data:{error_code:0,...data}})
test('only the owner approved account may be verified, and the IPC result contains no secrets',async()=>{
  const calls=[]
  const result=await verifyDouyin(grant,async(url,opts)=>{
    calls.push(url)
    assert.equal(opts.redirect,'error')
    assert.equal(opts.method,'POST')
    if(calls.length===1){
      assert.equal(opts.body.get('refresh_token'),'fixture-refresh')
      assert.equal(opts.body.get('client_key'),'app')
      return mock({open_id:'one',access_token:'fixture-access',scope:'user_info'})
    }
    assert.equal(opts.headers['access-token'],'fixture-access')
    return mock({open_id:'one',nickname:'云',mobile:'private'})
  })
  assert.deepEqual(calls,['https://open.douyin.com/oauth/refresh_token/','https://open.douyin.com/oauth/userinfo/'])
  assert.deepEqual(result,{state:'ready',name:'云'})
})
test('missing, mismatched, expired, denied and network failure are distinct, never retried',async()=>{
  assert.equal((await verifyDouyin({},async()=>assert.fail())).state,'missing')
  for(const [data,state] of [[{error_code:10010},'expired'],[{open_id:'other',access_token:'wrong'},'mismatch'],
      [{scope:'video.list',access_token:'wrong',open_id:'one'},'scope'],[{error_code:500},'error']]){
    let count=0
    assert.deepEqual(await verifyDouyin(grant,async()=>{count++;return mock(data)}),{state})
    assert.equal(count,1)
  }
  assert.deepEqual(await verifyDouyin(grant,async()=>{throw Error('private')}),{state:'error'})
})
