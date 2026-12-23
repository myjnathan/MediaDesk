import fs from "node:fs";
import path from "node:path";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const request = JSON.parse(Buffer.concat(chunks).toString("utf8"));
const workspace = process.env.MEDIADESK_HARNESS_WORKSPACE ?? process.cwd();
let answered = false;

function reply(value) {
  answered = true;
  process.stdout.write(JSON.stringify({ version: 1, id: request.id, ...value }) + "\n");
}

function caught(error) {
  return {
    ok: false,
    error: {
      code: typeof error?.code === "string" ? error.code : "FIXTURE_ERROR",
      message: error instanceof Error ? error.message : String(error),
      unknown: false,
    },
  };
}

try {
  switch (request.action) {
    case "echo":
      reply({ ok: true, result: request.input ?? null });
      break;
    case "env":
      reply({
        ok: true,
        result: {
          keys: Object.keys(process.env).sort(),
          workspace: process.env.MEDIADESK_HARNESS_WORKSPACE ?? null,
          mode: process.env.MEDIADESK_HARNESS_SANDBOX_MODE ?? null,
        },
      });
      break;
    case "read":
      reply({ ok: true, result: fs.readFileSync(path.resolve(workspace, request.input.path), "utf8") });
      break;
    case "write":
      fs.writeFileSync(path.resolve(workspace, request.input.path), request.input.text, "utf8");
      reply({ ok: true, result: { wrote: true } });
      break;
    case "append":
      fs.appendFileSync(path.resolve(workspace, request.input.path), request.input.text ?? "run\n", "utf8");
      reply({ ok: true, result: { appended: true } });
      break;
    case "sleep":
      await new Promise((resolve) => setTimeout(resolve, request.input.ms));
      reply({ ok: true, result: { slept: request.input.ms, marker: request.input.marker ?? null } });
      break;
    case "large":
      reply({ ok: true, result: { data: "x".repeat(request.input.size ?? 2048) } });
      break;
    case "fail":
      reply({ ok: false, error: { code: "FIXTURE_FAILED", message: "fixture failed", unknown: false } });
      break;
    case "crash":
      process.exit(2);
    case "garbage":
      reply({ ok: true, result: "placeholder" });
      process.stdout.write("this is not json\n");
      break;
    case "wrong-id":
      process.stdout.write(JSON.stringify({ version: 1, id: "different", ok: true, result: null }) + "\n");
      answered = true;
      break;
    default:
      reply({ ok: false, error: { code: "FIXTURE_UNKNOWN_ACTION", message: "unknown action", unknown: false } });
  }
} catch (error) {
  reply(caught(error));
}

if (!answered) process.exitCode = 1;
