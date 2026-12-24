window.__ModuleLoader__.load({
  id: "@mediadesk/dsh-web-extension",
  factory: require => {
    const module = { exports: {} };
    const exports = module.exports;
    const React = require("react");

    function IllustrationReceipt(props) {
      const phase = typeof props.phase === "string" ? props.phase : "unknown";
      const block = phase === "result" && props.block && typeof props.block === "object" ? props.block : null;
      const failed = Boolean(block && block.isError === true);
      const errorCode = failed && block.error && typeof block.error.code === "string"
        ? block.error.code.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 64) : "";
      const receipt = phase === "preparing" ? "工具准备中；尚未收到 PNG 结果。"
        : phase === "result" ? (failed
          ? "工具未成功；仅只读告知，不代表图片已生成、批准或发布。" + (errorCode ? " 错误码：" + errorCode : "")
          : "已收到官方工具结果；仅只读展示，不代表图片已批准或发布。")
        : phase === "start" ? "工具执行中；宿主尚未返回 PNG 结果。" : "工具状态未知；仅只读展示，不推断图片结果。";
      return React.createElement(
        "div",
        { "data-mediadesk": "illustration-toolview", "data-readonly": "true", role: "status" },
        "MediaDesk PNG 回执 · " + receipt,
      );
    }

    function CandidateReviewBody(props) {
      return React.createElement(
        "div",
        { "data-mediadesk": "candidate-action-card", "data-readonly": "true" },
        props.summary,
        React.createElement("p", null, "候选审阅仅只读展示官方摘要；不创建草稿、不批准、不发布，也不提供业务操作。"),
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
