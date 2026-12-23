const pending = new Map();
let sequence = 0;

process.on("message", (message) => {
  if (!message || message.kind !== "harness.capability.response" || message.version !== 1) return;
  const waiter = pending.get(message.requestId);
  if (!waiter) return;
  pending.delete(message.requestId);
  if (message.ok) {
    waiter.resolve(message.result);
    return;
  }
  const error = new Error(message.error?.message ?? "host capability failed");
  error.code = message.error?.code ?? "CAPABILITY_FAILED";
  error.unknown = message.error?.unknown === true;
  waiter.reject(error);
});

function callHost(capability, input) {
  if (typeof process.send !== "function") return Promise.reject(new Error("host bridge channel missing"));
  const requestId = `request-${++sequence}`;
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject });
    try {
      process.send({
        kind: "harness.capability.request",
        version: 1,
        id: request.id,
        requestId,
        capability,
        input,
      });
    } catch (error) {
      pending.delete(requestId);
      reject(error);
    }
  });
}

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const request = JSON.parse(Buffer.concat(chunks).toString("utf8"));
let answered = false;

function reply(value) {
  answered = true;
  process.stdout.write(JSON.stringify({ version: 1, id: request.id, ...value }) + "\n");
  if (process.connected) process.disconnect();
}

try {
  switch (request.action) {
    case "bridge": {
      const result = await callHost(request.input.capability, request.input.input);
      reply({ ok: true, result });
      break;
    }
    case "bridge-two": {
      const first = await callHost("first", request.input);
      const second = await callHost("second", first);
      reply({ ok: true, result: second });
      break;
    }
    case "bridge-large": {
      const result = await callHost("lookup", "x".repeat(request.input.size));
      reply({ ok: true, result });
      break;
    }
    default:
      reply({ ok: false, error: { code: "BRIDGE_FIXTURE_UNKNOWN", message: "unknown action", unknown: false } });
  }
} catch (error) {
  reply({
    ok: false,
    error: {
      code: typeof error?.code === "string" ? error.code : "BRIDGE_FIXTURE_ERROR",
      message: error instanceof Error ? error.message : String(error),
      unknown: error?.unknown === true,
    },
  });
}

if (!answered) process.exitCode = 1;
