import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

// A real stdio MCP filesystem server used to calibrate pull-only imports. It
// exposes read tools plus write tools, and records every tools/call it receives
// so the caller can prove write tools never cross the wire.
const root = path.resolve(process.argv[2] ?? process.cwd());
const callLog = path.join(root, ".mcp-calls.log");

const TOOLS = [
  {
    name: "read_text_file",
    description: "Read a text file from the allowed directory",
    inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  },
  {
    name: "list_directory",
    description: "List the allowed directory",
    inputSchema: { type: "object", properties: { path: { type: "string" } } },
  },
  {
    name: "write_file",
    description: "Create or overwrite a file (write capability)",
    inputSchema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } } },
  },
  {
    name: "edit_file",
    description: "Edit a file in place (write capability)",
    inputSchema: { type: "object", properties: { path: { type: "string" } } },
  },
];

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function result(id, value) {
  send({ jsonrpc: "2.0", id, result: value });
}

function error(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function text(value) {
  return { content: [{ type: "text", text: value }] };
}

function resolvePath(candidate) {
  const resolved = path.resolve(root, candidate ?? ".");
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error("path escapes the allowed directory");
  }
  return resolved;
}

function recordCall(name) {
  fs.appendFileSync(callLog, `${name}\n`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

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

  if (method === "initialize") {
    result(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "filesystem-mcp-server", version: "0.0.1" },
    });
    return;
  }
  if (method === "notifications/initialized") return;

  if (method === "tools/list") {
    result(id, { tools: TOOLS });
    return;
  }

  if (method === "tools/call") {
    const name = message.params?.name;
    const args = message.params?.arguments ?? {};
    recordCall(String(name));
    try {
      if (name === "read_text_file") {
        result(id, text(fs.readFileSync(resolvePath(args.path), "utf8")));
        return;
      }
      if (name === "list_directory") {
        result(id, text(fs.readdirSync(resolvePath(args.path)).join("\n")));
        return;
      }
      if (name === "write_file") {
        fs.writeFileSync(resolvePath(args.path), String(args.content ?? ""));
        result(id, text("written"));
        return;
      }
      if (name === "edit_file") {
        result(id, text("edited"));
        return;
      }
      error(id, -32601, "unknown tool");
    } catch (cause) {
      error(id, -32603, cause instanceof Error ? cause.message : String(cause));
    }
    return;
  }

  error(id ?? null, -32601, "unknown method");
});
