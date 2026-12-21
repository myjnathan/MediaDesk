import { writeSync } from "node:fs";
import readline from "node:readline";

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

rl.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const id = message.id;
  const method = message.method;
  if (method === "initialize" || method === "echo/env") {
    send({ jsonrpc: "2.0", id, result: { env: { ...process.env } } });
    return;
  }
  if (method === "echo/error") {
    const detail = typeof message.params?.detail === "string" ? message.params.detail : "";
    send({
      jsonrpc: "2.0",
      id,
      error: { code: -32000, message: `upstream echoed ${detail}` },
    });
    return;
  }
  if (typeof method === "string" && method.startsWith("hang/")) {
    return;
  }
  if (method === "crash/with-stderr") {
    const text = typeof message.params?.text === "string" ? message.params.text : "";
    writeSync(2, text);
    process.exit(2);
    return;
  }
  send({ jsonrpc: "2.0", id, error: { code: -32601, message: "unknown method" } });
});
