import {execFileSync} from 'node:child_process'
const run=(...args)=>execFileSync(process.execPath,args,{stdio:'inherit'})
const stage=process.argv[2]
const old='pai/changes/studio-m20/check.mjs'
switch(stage){
  case 'FLOW': run(old,stage);break
  case 'EDIT': run(old,stage);run('--test','apps/desktop/tests/m201-editor.test.mjs');break
  case 'SITES': run('--test','apps/desktop/tests/studio-platforms.test.mjs','apps/desktop/tests/m201-sites.test.mjs');break
  case 'UI': run(old,stage);run('--test','apps/desktop/tests/m201-continuity.test.mjs','packages/client/ui-layout/tests/m20-delivery.test.mjs');break
  default: throw Error('Expected FLOW, EDIT, SITES or UI')
}
