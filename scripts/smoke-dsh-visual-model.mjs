import { createServer } from "node:http";

/** Loopback tool-calling model for the isolated illustration + Markdown UI journey. */
export async function startVisualModelStub() {
  const requests = [];
  let drawCalls = 0;
  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", chunk => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const tools = (body.tools ?? []).map(tool => tool.function?.name);
      if (!tools.includes("illustration_render")) { requests.push({ tools, ignored: true }); response.writeHead(204).end(); return; }
      const latestUser = [...body.messages].reverse().find(message => message.role === "user");
      const userText = JSON.stringify(latestUser?.content ?? "");
      const toolMessages = body.messages.filter(message => message.role === "tool").map(message => typeof message.content === "string" ? message.content : JSON.stringify(message.content));
      const latestToolText = toolMessages.at(-1) ?? "";
      const promptText = JSON.stringify(body.messages);
      requests.push({ tools, roles: body.messages.map(message => message.role), latestToolText, storyGuidance: promptText.includes("你是 MediaDesk 创作助手"), drawGuidance: promptText.includes("必须立刻调用 illustration_render") });
      const draw = { title: "机械臂进化60年 · 封面", subtitle: "从汽车产线到人机共舞", badge: "1961 → 2026", theme: "dark-tech", width: 640, height: 480 };
      drawCalls += 1;
      const call = body.messages.at(-1)?.role === "tool" ? null : {
        index: 0, id: `call_draw_r135_${drawCalls}`, type: "function", function: { name: "illustration_render", arguments: JSON.stringify(
          userText.includes("BROKEN_DRAW_R135") ? { ...draw, width: 8 }
            : userText.includes("PRESET_R135") ? { title: "机械臂进化60年 · 模板封面", subtitle: "从汽车产线到人机共舞", badge: "1961 → 2026", theme: "light-editorial", width: 960, height: 576 }
              : draw) },
      };
      const final = userText.includes("BROKEN_DRAW_R135")
        ? "绘图参数被宿主拒绝，这次没有生成图片；请把尺寸改为 128–1600 后重试。"
        : [
            "## 机械臂绘图已生成", "", "已通过 **illustration_render** 在本机渲染并显示，产物是 `PNG`。", "",
            "| 元素 | 内容 |", "| --- | --- |", "| 场景 | 工业机械臂 |", "| 状态 | 已渲染，待审阅 |", "",
            "```js", "const stage = '封面';", "console.log(stage);", "```", "",
            '<img src="https://tracker.invalid/pixel.png" onerror="window.__visualXss=1">',
          ].join("\n");
      const delta = (value, finish) => `data: ${JSON.stringify({ id: "visual-fixture", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end((call ? delta({ role: "assistant", tool_calls: [call] }, null) + delta({}, "tool_calls") : delta({ role: "assistant", content: final }, null) + delta({}, "stop"))
        + `data: ${JSON.stringify({ id: "visual-fixture", choices: [], usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return { port: server.address().port, requests, close: () => new Promise(resolve => server.close(resolve)) };
}
