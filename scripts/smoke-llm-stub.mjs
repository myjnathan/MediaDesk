import http from "node:http";

export const GOOD_KEY = "sk-e2e-live";
export const BAD_KEY = "sk-e2e-bad";
export const REVISED_MARKDOWN = "# E2E 标题\n\n第一段已优化。\n\n---\n\n第二页已优化。";
export const PI_REVISED_MARKDOWN = "# E2E 标题\n\n第一段 Pi 建议。\n\n---\n\n第二页 Pi 建议。";

const activeStreams = new Set();

export async function closeElectronApp(app, timeoutMs = 10_000) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      app.process()?.kill("SIGKILL");
      resolve();
    }, timeoutMs);
  });
  try {
    await Promise.race([app.close().catch(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => (part && typeof part.text === "string" ? part.text : "")).join("\n");
  }
  return "";
}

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
      if (request.method === "GET" && (request.url === "/v1/models" || request.url === "/models")) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            data: [
              { id: "stub-chat-pro", owned_by: "e2e-stub" },
              { id: "stub-writer-fast", owned_by: "e2e-stub" },
            ],
          }),
        );
        return;
      }
      if (request.method === "GET") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ ok: true }));
        return;
      }
      requests.push({ url: request.url, body });
      if (key === GOOD_KEY) {
        if (body && body.stream === true) {
          // pi-ai's OpenAI-completions transport streams via SSE; emit chunks the
          // OpenAI SDK can accumulate back into the same body.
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
          const messages = Array.isArray(body.messages) ? body.messages : [];
          const latestUser = [...messages].reverse().find((message) => message?.role === "user");
          const latestText = latestUser ? textOf(latestUser.content) : "";
          const hasToolResult = messages.some((message) => message?.role === "tool");

          if (latestText.includes("PI_SLOW")) {
            // Hold the agent turn open so the UI can abort it mid-stream.
            const timer = setInterval(() => {
              if (response.writableEnded || response.destroyed) return;
              response.write(": ping\n\n");
            }, 500);
            const stop = () => clearInterval(timer);
            request.on("close", stop);
            response.on("close", stop);
            response.on("error", stop);
            const cleanup = () => {
              stop();
              if (!response.writableEnded) response.end();
              activeStreams.delete(cleanup);
            };
            activeStreams.add(cleanup);
            return;
          }

          const edit = /PI_EDIT:([A-Za-z0-9._-]+)/.exec(latestText);
          if (!hasToolResult && edit) {
            const args = JSON.stringify({ draftId: edit[1], markdown: PI_REVISED_MARKDOWN });
            response.write(
              chunk(
                {
                  role: "assistant",
                  tool_calls: [
                    {
                      index: 0,
                      id: "call_pi_edit",
                      type: "function",
                      function: { name: "propose_draft_edit", arguments: args },
                    },
                  ],
                },
                "tool_calls",
              ),
            );
            response.write("data: [DONE]\n\n");
            response.end();
            return;
          }

          const reply = hasToolResult
            ? "已生成段落修改建议，请查看预览。"
            : REVISED_MARKDOWN;
          const midpoint = Math.max(1, Math.floor(reply.length / 2));
          response.write(chunk({ role: "assistant", content: reply.slice(0, midpoint) }));
          response.write(chunk({ content: reply.slice(midpoint) }));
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
    close: () =>
      new Promise((resolve) => {
        for (const cleanup of activeStreams) cleanup();
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
