import assert from "node:assert/strict";
import test from "node:test";
import {
  WECHAT_ERROR_CODES,
  WechatDriverError,
  buildWechatDraftCreateScript,
  buildWechatFiletransferUrl,
  buildWechatMaterialUploadScript,
  buildWechatOperateAppmsgForm,
  extractWechatAuthMeta,
  parseWechatCreateDraftResponse,
  stripWechatExternalLinks,
} from "../apps/desktop/src/adapters/weixin-driver.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
} from "../apps/desktop/src/adapters/session-protocol.ts";

const SAMPLE_HTML = `<!doctype html><html><head><script>
window.__mp = {
  data: {
    t: "1234567890",
    ticket: "wx_ticket_abc==",
    user_name: "gh_1234567890abcdef",
    nick_name: "测试公众号",
    time: "1700000000"
  }
};
</script></head></html>`;

const META = {
  token: "1234567890",
  ticket: "wx_ticket_abc==",
  userName: "gh_1234567890abcdef",
  nickName: "测试公众号",
  svrTime: "1700000000",
};

test("extractWechatAuthMeta captures the five baseline fields", () => {
  assert.deepEqual(extractWechatAuthMeta(SAMPLE_HTML), META);
});

test("extractWechatAuthMeta returns null for empty or incomplete documents", () => {
  assert.equal(extractWechatAuthMeta(""), null);
  assert.equal(extractWechatAuthMeta("<html></html>"), null);
  const withoutTicket = SAMPLE_HTML.replace(/ticket:\s*"[^"]*"/, "");
  assert.equal(extractWechatAuthMeta(withoutTicket), null);
});

test("WECHAT_ERROR_CODES exposes exactly 22 documented codes", () => {
  assert.equal(Object.keys(WECHAT_ERROR_CODES).length, 22);
  for (const code of [-6, -8, 200003, 64507]) {
    assert.equal(typeof WECHAT_ERROR_CODES[code], "string");
  }
});

test("buildWechatFiletransferUrl emits the full upload_material query", () => {
  const url = buildWechatFiletransferUrl(META, 3, "0.5");
  assert.ok(url.startsWith("https://mp.weixin.qq.com/cgi-bin/filetransfer?"));
  assert.match(url, /action=upload_material/);
  assert.match(url, /f=json/);
  assert.match(url, /scene=8/);
  assert.match(url, /writetype=doublewrite/);
  assert.match(url, /groupid=1/);
  assert.match(url, /ticket_id=gh_1234567890abcdef/);
  assert.match(url, /ticket=wx_ticket_abc%3D%3D/);
  assert.match(url, /svr_time=1700000000/);
  assert.match(url, /token=1234567890/);
  assert.match(url, /lang=zh_CN/);
  assert.match(url, /seq=3/);
  assert.match(url, /t=0\.5/);
});

test("buildWechatMaterialUploadScript posts the six expected FormData fields", () => {
  const script = buildWechatMaterialUploadScript(
    { name: "cover.png", bytesBase64: "aGVsbG8=", contentType: "image/png" },
    "https://mp.weixin.qq.com/cgi-bin/filetransfer",
  );
  for (const field of ["type", "id", "name", "lastModifiedDate", "size", "file"]) {
    assert.match(script, new RegExp(`form\\.append\\("${field}"`));
  }
  assert.match(script, /credentials: "include"/);
});

test("stripWechatExternalLinks removes external anchors but keeps text and internal links", () => {
  const html =
    '看<a href="https://example.com/x">外部</a>与<a href="https://mp.weixin.qq.com/s/abc">内部</a>';
  const stripped = stripWechatExternalLinks(html);
  assert.equal(stripped.includes("example.com"), false);
  assert.match(stripped, /看外部与/);
  assert.match(stripped, /<a href="https:\/\/mp\.weixin\.qq\.com\/s\/abc">内部<\/a>/);
});

test("buildWechatOperateAppmsgForm produces exactly 44 keys including required fields", () => {
  const form = buildWechatOperateAppmsgForm({
    token: "1234567890",
    title: "标题",
    content: "正文",
    cdnUrl: "https://mmbiz.qpic.cn/cover.png",
    fileId: "file-1",
  });
  assert.equal(Object.keys(form).length, 44);
  assert.equal(form.token, "1234567890");
  assert.equal(form.AppMsgId, "");
  assert.equal(form.count, "1");
  assert.equal(form.title0, "标题");
  assert.equal(form.content0, "正文");
  assert.equal(form.cdn_url0, "https://mmbiz.qpic.cn/cover.png");
  assert.equal(form.fileid0, "file-1");
  assert.equal(form.auto_gen_digest0, "1");
});

test("parseWechatCreateDraftResponse returns ids and maps the three error classes", () => {
  const success = parseWechatCreateDraftResponse(
    { base_resp: { ret: 0 }, appmsgid: 2200000123 },
    "1234567890",
  );
  assert.equal(success.appMsgId, "2200000123");
  assert.match(success.editUrl, /type=77/);
  assert.match(success.editUrl, /appmsgid=2200000123/);
  assert.match(success.editUrl, /token=1234567890/);

  assert.throws(
    () => parseWechatCreateDraftResponse({ base_resp: { ret: -6 } }, "t"),
    (error: unknown) =>
      error instanceof HumanActionRequiredError && error.platform === "wechat-mp",
  );
  assert.throws(
    () => parseWechatCreateDraftResponse({ base_resp: { ret: 200003 } }, "t"),
    (error: unknown) => error instanceof SessionExpiredError,
  );
  assert.throws(
    () => parseWechatCreateDraftResponse({ base_resp: { ret: 64507 } }, "t"),
    (error: unknown) => error instanceof WechatDriverError && error.ret === 64507,
  );
});

test("buildWechatDraftCreateScript posts form-encoded credentials", () => {
  const script = buildWechatDraftCreateScript("https://mp.weixin.qq.com/cgi-bin/operate_appmsg", {
    token: "abc",
    title0: "标题",
  });
  assert.match(script, /credentials: "include"/);
  assert.match(script, /application\/x-www-form-urlencoded/);
  assert.match(script, /URLSearchParams/);
});
