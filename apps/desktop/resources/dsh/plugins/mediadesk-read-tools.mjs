/** Read-only catalog additions for the official DSH tool registry. */
export function registerReadTools(ctx, defineTool, callHost) {
  ctx.tools.register(defineTool({
    name: "works_get",
    host: "independent",
    description: "Read one authorized MediaDesk work by workId: full Xiaohongshu title, body, tags, four card titles/captions, approval and revision state, English X text/posts, saved authorized sources and notice. Use after works_list_recent or when the user asks to inspect, quote, review, or edit an existing work. Read-only; never edits or publishes.",
    parameters: {
      workId: { type: "string", required: true, description: "Exact work id returned by works_list_recent or a previous tool result." },
    },
    output: {
      schema: { type: "object", additionalProperties: false, properties: { work: { type: "object", required: true, additionalProperties: true } } },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) {
      if (typeof args.workId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(args.workId)) throw new Error("workId must be an id returned by a works tool");
      return await callHost("/v1/works/get", { workId: args.workId });
    },
  }));
  ctx.tools.register(defineTool({
    name: "candidates_list",
    host: "independent",
    description: "List recent structured story candidates already saved for the authorized MediaDesk account, newest first, with candidateId, title/body/tags/cards and exact reported token usage. Read-only. Candidates require human review before creating a draft or adopting fields.",
    parameters: {
      limit: { type: "integer", description: "Maximum recent candidates to return, from 1 to 20 (default 5)." },
    },
    output: {
      schema: { type: "object", additionalProperties: false, properties: { candidates: { type: "array", required: true, items: { type: "object", additionalProperties: true } } } },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) {
      const limit = args.limit ?? 5;
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error("limit must be an integer from 1 to 20");
      return await callHost("/v1/candidates/list", { limit });
    },
  }));
  ctx.tools.register(defineTool({
    name: "candidates_get",
    host: "independent",
    description: "Read one saved structured candidate by candidateId, including full title/body/tags/four card titles and captions, source digest, model alias and exact token usage. Use to accurately summarize a candidate for review; never approve or publish on the user's behalf.",
    parameters: {
      candidateId: { type: "string", required: true, description: "Exact candidateId returned by story_generate or candidates_list." },
    },
    output: {
      schema: { type: "object", additionalProperties: false, properties: { candidate: { type: "object", required: true, additionalProperties: true } } },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
    },
    async execute(args) {
      if (typeof args.candidateId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(args.candidateId)) throw new Error("candidateId must be an id returned by story_generate or candidates_list");
      return await callHost("/v1/candidates/get", { candidateId: args.candidateId });
    },
  }));
}
