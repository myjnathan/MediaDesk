/** Official DSH tool registration; the host rasterizes the supplied drawing code and owns the PNG. */
export function registerIllustrationTool(ctx, defineTool, callHost) {
  ctx.tools.register(defineTool({
    name: "illustration_render",
    host: "independent",
    guidance: {
      order: "MCP_SERVERS",
      text: "在 MediaDesk 对话中，用户要图片、配图、封面、海报或说“用代码画”时，必须立刻调用 illustration_render；绘图代码由 MediaDesk 工具内部生成并在本机执行，模型只负责填写画面语义，不需要也不能手写 SVG/CSS/HTML。不要声称没有代码执行能力，不要粘贴代码代替出图，更不要在 reasoning 中规划坐标、路径、渐变、配色或源码。直接传 title、subtitle、badge、theme（dark-tech 或 light-editorial）、width、height，通常一次工具调用即可完成。工具成功后界面直接显示 PNG，最终只做简短说明。",
    },
    description: "Create and render a real PNG cover in MediaDesk chat. You supply only semantic design fields; MediaDesk itself writes self-contained SVG/CSS drawing code and executes it locally in a sandbox. No HTML, SVG, Canvas or coordinate planning is accepted from the model. Whenever the user asks to draw, illustrate, render with code, make a cover or poster, call this immediately with title plus optional subtitle, badge, theme, width, height. Never paste code as a substitute. The finished image appears automatically in chat.",
    parameters: {
      title: { type: "string", required: true, description: "Short Chinese title shown above the rendered image, 1 to 80 characters." },
      subtitle: { type: "string", description: "Optional cover subtitle, up to 100 characters. Built-in template takes care of layout." },
      badge: { type: "string", description: "Optional short cover badge or timeline (e.g. 1961 → 2026), up to 40 characters." },
      theme: { type: "string", description: "Optional built-in cover theme: dark-tech (default) or light-editorial." },
      width: { type: "integer", description: "Output width in pixels, 128 to 1600; defaults to 1080." },
      height: { type: "integer", description: "Output height in pixels, 128 to 1600; defaults to 1080." },
    },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: {
          status: { type: "string", required: true }, artifactId: { type: "string", required: true },
          title: { type: "string", required: true }, width: { type: "integer", required: true },
          height: { type: "integer", required: true }, mimeType: { type: "string", required: true },
        },
      },
      render: (_args, value) => [{ type: "text", text: `已渲染并在左侧对话展示图片「${String(value.title)}」(artifact ${String(value.artifactId)})。请勿再次粘贴原始绘图代码冒充图片；简短说明画面即可。` }],
    },
    async execute(args) {
      const title = typeof args.title === "string" ? args.title.trim() : "";
      const subtitle = typeof args.subtitle === "string" ? args.subtitle.trim() : undefined;
      const badge = typeof args.badge === "string" ? args.badge.trim() : undefined;
      const theme = typeof args.theme === "string" ? args.theme.trim() : undefined;
      if (title.length < 1 || title.length > 80
        || (subtitle !== undefined && (subtitle.length < 1 || subtitle.length > 100))
        || (badge !== undefined && (badge.length < 1 || badge.length > 40)) || (theme !== undefined && !["dark-tech", "light-editorial"].includes(theme))) {
        throw new Error("invalid illustration template parameters");
      }
      const body = { title, ...(subtitle !== undefined ? { subtitle } : {}), ...(badge !== undefined ? { badge } : {}), ...(theme !== undefined ? { theme } : {}),
        ...(args.width !== undefined ? { width: args.width } : {}), ...(args.height !== undefined ? { height: args.height } : {}) };
      return await callHost("/v1/illustration/render", body, 30_000);
    },
  }));
}
