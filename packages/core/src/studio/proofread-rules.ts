// Curated 易混词/错别字 rule table for the fully local proofreading engine.
// Each pattern matches exactly the wrong span (context lives in look-arounds)
// so the editor can rewrite just that token. Deterministic: no LLM, network,
// wall clock or randomness.

export interface ProofreadRule {
  id: string;
  label: string;
  /** Global regex whose entire match is the wrong span to replace. */
  pattern: RegExp;
  /** Corrected text for the matched span. */
  suggestion: string;
  /** Short Chinese explanation shown beside the finding. */
  note: string;
}

export const PROOFREAD_RULES: readonly ProofreadRule[] = [
  {
    id: "zai-ci",
    label: "在次 → 再次",
    pattern: /在(?=次)/g,
    suggestion: "再",
    note: "「在次」应为「再次」",
  },
  {
    id: "zaijia-zaijie",
    label: "在接再厉 → 再接再厉",
    pattern: /在接再厉/g,
    suggestion: "再接再厉",
    note: "「在接再厉」应为「再接再厉」",
  },
  {
    id: "denglu-login",
    label: "登陆 → 登录",
    // 登陆 only means 登录 before a platform/account context; a beach landing
    // (登陆海岸) or a space mission (登陆月球) is legitimate and stays untouched.
    pattern:
      /登陆(?=公众号|平台|网站|网址|账号|帐号|账户|后台|系统|首页|页面|注册|小程序|App|app)/g,
    suggestion: "登录",
    note: "「登陆」应为「登录」",
  },
  {
    id: "zhang-account",
    label: "帐 → 账",
    // 帐 is a curtain; money/account contexts use 账 (账号/账户/账本/账目).
    pattern: /帐(?=[号户本目单务])/g,
    suggestion: "账",
    note: "「帐」应为「账」",
  },
  {
    id: "jingran",
    label: "竞然 → 竟然",
    pattern: /竞然/g,
    suggestion: "竟然",
    note: "「竞然」应为「竟然」",
  },
  {
    id: "zuowei",
    label: "做为 → 作为",
    pattern: /做为/g,
    suggestion: "作为",
    note: "「做为」应为「作为」",
  },
  {
    id: "jishi",
    label: "既使 → 即使",
    pattern: /既使/g,
    suggestion: "即使",
    note: "「既使」应为「即使」",
  },
  {
    id: "annai",
    label: "按耐 → 按捺",
    pattern: /按耐/g,
    suggestion: "按捺",
    note: "「按耐」应为「按捺」",
  },
];
