import assert from "node:assert/strict";
import test from "node:test";
import {IPC_CHANNELS,IPC_ERROR_CODES,isIpcChannel} from "../apps/desktop/src/shared/ipc-channels.ts";
import {validateIpcSender} from "../apps/desktop/src/main/ipc-sender-guard.ts";
import {fail} from "../apps/desktop/src/main/ipc-result.ts";

test("only the trusted workspace frame can access the desktop bridge",()=>{
  const frame={url:"file:///app/index.html"};
  assert(validateIpcSender({senderFrame:frame},frame));
  for(const senderFrame of [null,{...frame},{url:"https://example.com/"}]){
    assert.equal(validateIpcSender({senderFrame},frame),false);
  }
  assert(isIpcChannel("web:side"));
  assert(!isIpcChannel("web:execute"));
  assert.equal(new Set(IPC_CHANNELS).size,IPC_CHANNELS.length);
  for(const code of IPC_ERROR_CODES){
    const result=fail(code);
    assert(!result.ok&&result.error.message.trim());
  }
});
