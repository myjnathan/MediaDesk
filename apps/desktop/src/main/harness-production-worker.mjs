let nextRequest = 0;
const pending = new Map();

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

function requestHost(capability, input) {
  if (typeof process.send !== "function") return Promise.reject(new Error("host capability channel missing"));
  const requestId = `worker-${++nextRequest}`;
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject });
    try {
      process.send({
        kind: "harness.capability.request",
        version: 1,
        id: incoming.id,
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
const incoming = JSON.parse(Buffer.concat(chunks).toString("utf8"));

function reply(message) {
  process.stdout.write(JSON.stringify({ version: 1, id: incoming.id, ...message }) + "\n");
  if (process.connected) process.disconnect();
}

try {
  if (incoming.action !== "delegate.execute") {
    throw Object.assign(new Error("unsupported production action"), { code: "WORKER_UNKNOWN_ACTION", unknown: false });
  }
  if (incoming.input?.step !== "research" && incoming.input?.step !== "draft") {
    throw Object.assign(new Error("invalid delegate step"), { code: "DELEGATE_INVALID_STEP", unknown: false });
  }
  const result = await requestHost("delegate.execute", { step: incoming.input.step });
  reply({ ok: true, result: result ?? null });
} catch (error) {
  reply({
    ok: false,
    error: {
      code: typeof error?.code === "string" ? error.code : "DELEGATE_WORKER_FAILED",
      message: error instanceof Error ? error.message : String(error),
      unknown: error?.unknown === true,
    },
  });
}
