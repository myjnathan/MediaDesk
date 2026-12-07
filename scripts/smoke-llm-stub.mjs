import http from "node:http";

export const GOOD_KEY = "sk-e2e-live";
export const BAD_KEY = "sk-e2e-bad";
export const REVISED_MARKDOWN = "# E2E 标题\n\n第一段已优化。\n\n---\n\n第二页已优化。";

export async function startLlmStub() {
  const requests = [];
  const server = http.createServer((request, response) => {
    let raw = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      let body = null;
      try {
        body = JSON.parse(raw);
      } catch {
        body = null;
      }
      const authorization = request.headers.authorization ?? "";
      const key = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
      requests.push({ url: request.url, body });
      if (key === GOOD_KEY) {
        if (body && body.stream === true) {
          // pi-ai's OpenAI-completions transport streams via SSE; emit chunks the
          // OpenAI SDK can accumulate back into the same REVISED_MARKDOWN body.
          response.writeHead(200, {
            "content-type": "text/event-stream",
            "cache-control": "no-cache",
            connection: "keep-alive",
          });
          const created = Math.floor(Date.now() / 1000);
          const envelope = {
            id: "chatcmpl-e2e",
            object: "chat.completion.chunk",
            created,
            model: typeof body.model === "string" ? body.model : "e2e-model",
          };
          const chunk = (delta, finish = null) =>
            `data: ${JSON.stringify({
              ...envelope,
              choices: [{ index: 0, delta, finish_reason: finish }],
            })}\n\n`;
          const midpoint = Math.max(1, Math.floor(REVISED_MARKDOWN.length / 2));
          response.write(chunk({ role: "assistant", content: REVISED_MARKDOWN.slice(0, midpoint) }));
          response.write(chunk({ content: REVISED_MARKDOWN.slice(midpoint) }));
          response.write(chunk({}, "stop"));
          response.write("data: [DONE]\n\n");
          response.end();
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({ choices: [{ message: { content: REVISED_MARKDOWN } }] }),
        );
        return;
      }
      response.writeHead(401, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          error: {
            message: "Incorrect API key provided",
            code: "invalid_api_key",
            type: "invalid_request_error",
          },
        }),
      );
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = address && typeof address === "object" ? address.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
