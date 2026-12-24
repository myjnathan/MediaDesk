import { writeFile } from "node:fs/promises";
import path from "node:path";
import { resolveDshRuntimePaths } from "../apps/desktop/src/main/dsh-chat-runtime.ts";
import { readRealEvalConfig, runStructuredModelEval } from "../apps/desktop/src/main/dsh-model-eval.ts";

const schema = "mediadesk-dsh-model-eval/v1";
const argv = process.argv.slice(2);
const authorized = argv.includes("--authorize-real-calls");
const outputIndex = argv.indexOf("--output");
const output = outputIndex >= 0 ? argv[outputIndex + 1] : undefined;
const allowed = argv.filter((_, index) => index !== outputIndex && index !== outputIndex + 1);

function emit(report, code) {
  const text = JSON.stringify(report, null, 2) + "\n";
  process.stdout.write(text);
  if (output) return writeFile(path.resolve(output), text, { encoding: "utf8", mode: 0o600 }).then(() => code);
  return Promise.resolve(code);
}

async function main() {
  if (allowed.some(arg => arg !== "--authorize-real-calls") || (outputIndex >= 0 && !output)) {
    return emit({ schema, status: "not-run", ok: false, reason: "invalid-arguments",
      message: "用法：node scripts/dsh-model-eval.mjs --authorize-real-calls [--output report.json]" }, 2);
  }
  const loaded = readRealEvalConfig(process.env, authorized);
  if (!loaded.ok) return emit({ schema, status: "not-run", ok: false, reason: loaded.code, message: loaded.message }, 2);
  const paths = resolveDshRuntimePaths({ isPackaged: false, resourcesPath: "" });
  if (!paths) return emit({ schema, status: "not-run", ok: false, evidenceSource: "none", reason: "RUNTIME_UNAVAILABLE",
    message: "未找到随包官方 DSH runtime；未发起真实调用。" }, 2);
  const report = await runStructuredModelEval(loaded.config, { paths });
  return emit(report, report.qualityGatePassed ? 0 : 1);
}

main().then(code => { process.exitCode = code; }).catch(() => {
  process.stderr.write("评测未能完成：内部错误；未输出可能含凭据的异常细节。\n");
  process.exitCode = 2;
});
