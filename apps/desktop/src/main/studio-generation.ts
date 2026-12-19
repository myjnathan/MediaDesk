// A desktop runtime has one conversation. Stop discards late model output even
// when the configured provider cannot abort its own HTTP request.
const pending = new WeakMap<object, () => void>();

export function stopStudioGeneration(runtime: object): boolean {
  const stop = pending.get(runtime);
  if (!stop) return false;
  stop();
  return true;
}

export async function generateStudioText(
  runtime: object,
  generate: (signal: AbortSignal) => Promise<string>,
): Promise<string | null> {
  if (pending.has(runtime)) throw new Error("已有创作任务正在运行");
  const controller = new AbortController();
  let cancel!: () => void;
  const stopped = new Promise<null>((resolve) => { cancel = () => { controller.abort(); resolve(null); }; });
  pending.set(runtime, cancel);
  try {
    return await Promise.race([generate(controller.signal), stopped]);
  } finally {
    pending.delete(runtime);
  }
}
