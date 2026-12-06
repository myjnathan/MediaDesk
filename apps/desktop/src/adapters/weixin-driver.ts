import {
  HumanActionRequiredError,
  SessionExpiredError,
} from "./session-protocol.ts";

const WECHAT_PLATFORM = "wechat-mp" as const;

export class WechatDriverError extends Error {
  readonly ret: number;

  constructor(ret: number, message: string) {
    super(`WechatDriverError: ret=${ret} ${message}`);
    this.name = "WechatDriverError";
    this.ret = ret;
  }
}

export const WECHAT_ERROR_CODES: Readonly<Record<number, string>> = Object.freeze({
  [-6]: "验证码错误或已失效",
  [-8]: "需要完成人机验证",
  [-1]: "系统繁忙",
  200002: "参数错误",
  200003: "登录已过期，请重新登录",
  200013: "频率限制",
  64507: "正文包含不支持的站外链接",
  64508: "素材上传失败",
  64509: "标题过长",
  64510: "内容为空",
  64511: "图片过多",
  64512: "草稿创建失败",
  64513: "素材 ID 无效",
  64514: "账号未认证",
  64515: "内容含违规信息",
  64516: "保存草稿超时",
  64517: "权限不足",
  64518: "草稿数量超限",
  64519: "素材格式不支持",
  64520: "素材体积超限",
  64521: "重复提交",
  64522: "服务暂不可用",
});

export interface WechatAuthMeta {
  token: string;
  ticket: string;
  userName: string;
  nickName: string;
  svrTime: string;
}

function capture(source: string, pattern: RegExp): string | null {
  const match = source.match(pattern);
  return match?.[1] ?? null;
}

export function extractWechatAuthMeta(html: string): WechatAuthMeta | null {
  if (typeof html !== "string" || html.length === 0) return null;
  const token = capture(html, /data:\s*\{[\s\S]*?t:\s*["']([^"']+)["']/);
  const ticket = capture(html, /ticket:\s*["']([^"']+)["']/);
  const userName = capture(html, /user_name:\s*["']([^"']+)["']/);
  const nickName = capture(html, /nick_name:\s*["']([^"']+)["']/);
  const svrTime = capture(html, /time:\s*["'](\d+)["']/);
  if (!token || !ticket || !userName || !svrTime) return null;
  return { token, ticket, userName, nickName: nickName ?? "", svrTime };
}

export function buildWechatAuthMetaScript(): string {
  return "document.documentElement.outerHTML";
}

export function buildWechatFiletransferUrl(
  meta: WechatAuthMeta,
  seq: number | string,
  random: number | string,
): string {
  const params = [
    "action=upload_material",
    "f=json",
    "scene=8",
    "writetype=doublewrite",
    "groupid=1",
    `ticket_id=${encodeURIComponent(meta.userName)}`,
    `ticket=${encodeURIComponent(meta.ticket)}`,
    `svr_time=${encodeURIComponent(meta.svrTime)}`,
    `token=${encodeURIComponent(meta.token)}`,
    "lang=zh_CN",
    `seq=${encodeURIComponent(String(seq))}`,
    `t=${encodeURIComponent(String(random))}`,
  ];
  return `https://mp.weixin.qq.com/cgi-bin/filetransfer?${params.join("&")}`;
}

export interface WechatMaterialAsset {
  name: string;
  bytesBase64: string;
  contentType?: string;
  lastModifiedDate?: number;
}

export function buildWechatMaterialUploadScript(
  asset: WechatMaterialAsset,
  uploadUrl: string,
): string {
  const payload = JSON.stringify({
    name: asset.name,
    bytesBase64: asset.bytesBase64,
    contentType: asset.contentType ?? "image/png",
    lastModifiedDate: asset.lastModifiedDate ?? 0,
  });
  return `(async () => {
  const asset = ${payload};
  const binary = atob(asset.bytesBase64);
  const buffer = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) buffer[i] = binary.charCodeAt(i);
  const blob = new Blob([buffer], { type: asset.contentType });
  const form = new FormData();
  form.append("type", "image");
  form.append("id", asset.name);
  form.append("name", asset.name);
  form.append("lastModifiedDate", String(asset.lastModifiedDate));
  form.append("size", String(buffer.length));
  form.append("file", blob, asset.name);
  const wechatFiletransferUrl = ${JSON.stringify(uploadUrl)};
  const response = await fetch(wechatFiletransferUrl, { method: "POST", body: form, credentials: "include" });
  return await response.json();
})()`;
}

const ALLOWED_LINK =
  /https?:\/\/(?:mp\.weixin\.qq\.com|weixin\.qq\.com)(?:[/?#]|$)/i;

export function stripWechatExternalLinks(html: string): string {
  return html.replace(/<a\b[^>]*href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (full, href, inner) =>
    ALLOWED_LINK.test(String(href)) ? full : String(inner),
  );
}

export interface WechatOperateAppmsgInput {
  token: string;
  title: string;
  content: string;
  cdnUrl: string;
  fileId: string;
  digest?: string;
  author?: string;
}

export function buildWechatOperateAppmsgForm(
  input: WechatOperateAppmsgInput,
): Record<string, string> {
  return {
    token: input.token,
    lang: "zh_CN",
    f: "json",
    ajax: "1",
    random: "0",
    AppMsgId: "",
    count: "1",
    title0: input.title,
    author0: input.author ?? "",
    content0: input.content,
    digest0: input.digest ?? "",
    cdn_url0: input.cdnUrl,
    fileid0: input.fileId,
    auto_gen_digest0: "1",
    source_url0: "",
    short_src_url0: "",
    is_original0: "0",
    cover_url0: "",
    cover_type0: "0",
    show_cover_pic0: "0",
    need_open_comment0: "0",
    only_fans_can_comment0: "0",
    original_appmsg_id0: "",
    copyright_stat0: "0",
    copyright_type0: "0",
    can_reward0: "0",
    reward_wording0: "",
    column_id0: "",
    appmsg_type0: "9",
    promote_type0: "0",
    is_deleted0: "0",
    style_ctrl0: "0",
    ad_type0: "0",
    ad_content0: "",
    audio_file0: "",
    video_file0: "",
    image_info0: "",
    media_id0: "",
    media_type0: "0",
    pic_crop_235_1_0: "",
    pic_crop_1_1_0: "",
    sub_title0: "",
    cdn_url_back0: "",
    fileid_back0: "",
  };
}

export interface WechatDraftResult {
  appMsgId: string;
  editUrl: string;
}

export function parseWechatCreateDraftResponse(
  payload: unknown,
  token: string,
): WechatDraftResult {
  const record =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : {};
  const base = record.base_resp;
  const baseRecord =
    typeof base === "object" && base !== null ? (base as Record<string, unknown>) : {};
  const retValue = baseRecord.ret ?? record.ret;
  const ret = typeof retValue === "number" ? retValue : Number(retValue ?? 0);
  if (ret === -6 || ret === -8) {
    throw new HumanActionRequiredError(WECHAT_PLATFORM, "captcha");
  }
  if (ret === 200003) {
    throw new SessionExpiredError(WECHAT_PLATFORM);
  }
  if (Number.isFinite(ret) && ret !== 0) {
    throw new WechatDriverError(ret, WECHAT_ERROR_CODES[ret] ?? "创建草稿失败");
  }

  const idValue = record.appmsgid ?? record.appMsgId ?? record.app_msg_id;
  const appMsgId = idValue === undefined || idValue === null ? "" : String(idValue);
  const editUrl = `https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&type=77&appmsgid=${encodeURIComponent(appMsgId)}&token=${encodeURIComponent(token)}&lang=zh_CN`;
  return { appMsgId, editUrl };
}

export function buildWechatDraftCreateScript(
  formUrl: string,
  formFields: Record<string, string>,
): string {
  return `(async () => {
  const url = ${JSON.stringify(formUrl)};
  const fields = ${JSON.stringify(formFields)};
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) body.append(key, String(value));
  const response = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  return await response.json();
})()`;
}
