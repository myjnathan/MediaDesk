window.__ModuleLoader__.load({
  id: "@mediadesk/dsh-web-extension",
  factory: require => {
    const module = { exports: {} };
    const exports = module.exports;
    const React = require("react");

    function IllustrationReceipt(props) {
      const phase = typeof props.phase === "string" ? props.phase : "unknown";
      const receipt = phase === "result" ? "已收到官方工具结果；仅只读展示，不代表图片已批准或发布。" : "工具执行中；宿主尚未返回 PNG 结果。";
      return React.createElement(
        "div",
        { "data-mediadesk": "illustration-toolview", "data-readonly": "true", role: "status" },
        "MediaDesk PNG 回执 · " + receipt,
      );
    }

    function CandidateReviewBody() {
      return React.createElement(
        "div",
        { "data-mediadesk": "candidate-action-card", "data-readonly": "true" },
        "待审阅候选：仅预览，不创建草稿、不批准、不发布。",
      );
    }

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register("mediadesk", {
          zh: { candidate: "MediaDesk 候选审阅（只读）" },
          en: { candidate: "MediaDesk candidate review (read-only)" },
        }),
        "mediadesk-web-extension: locale",
      );
      ctx.effect(
        () => ctx.slots.register({
          name: "tool.call.toolview",
          key: "illustration_render",
          id: "@mediadesk/dsh-web-extension/illustration-receipt",
        }, IllustrationReceipt),
        "mediadesk-web-extension: PNG receipt view",
      );
      ctx.effect(
        () => ctx.actionCards.register({
          action: "mediadesk_candidate_review",
          locale: "mediadesk",
          Body: CandidateReviewBody,
        }),
        "mediadesk-web-extension: read-only candidate body",
      );
      document.documentElement.dataset.mediadeskExtension =
        "illustration_render:read-only;candidate:read-only";
    }

    exports.apply = apply;
    exports.inject = ["slots", "actionCards", "locale"];
    return module.exports;
  },
});
