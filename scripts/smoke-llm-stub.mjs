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
