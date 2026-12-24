import { _electron as electron } from "playwright-core";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = process.argv[2];
if (!output) {
  process.stderr.write("用法：node scripts/run-smoke-dsh-workbench-view.mjs <脱敏报告输出路径>\n");
  process.exitCode = 2;
} else {
  const compileDir = await mkdtemp(path.join(os.tmpdir(), "md-workbench-electron-build-"));
  let application;
  try {
    for (const name of ["dsh-workbench-runtime", "dsh-workbench-extension", "dsh-workbench-controller", "dsh-workbench-view", "dsh-workbench-electron-host"]) {
      const source = await readFile(path.join(root, "apps/desktop/src/main", `${name}.ts`), "utf8");
      const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, strict: true },
      }).outputText.replace(/require\("\.\/(dsh-workbench-[a-z-]+)\.ts"\)/g, 'require("./$1.cjs")');
      await writeFile(path.join(compileDir, `${name}.cjs`), compiled);
    }
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: "", MEDIADESK_WORKBENCH_COMPILED: compileDir,
      MEDIADESK_WORKBENCH_RESOURCES: path.join(root, "apps/desktop/resources/dsh") };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith("DSH_")) delete env[key];
    application = await electron.launch({ args: [path.join(root, "scripts/smoke-dsh-workbench-view.cjs"), "--output", path.resolve(output)], env, timeout: 15_000 });
    const child = application.process();
    const exited = new Promise(resolve => child.once("exit", () => resolve(true)));
    let timer;
    const timedOut = await Promise.race([exited.then(() => false), new Promise(resolve => { timer = setTimeout(() => resolve(true), 40_000); })]);
    clearTimeout(timer);
    if (timedOut) {
      await application.close().catch(() => undefined);
      throw Object.assign(Error("timeout"), { code: "SMOKE_TIMEOUT" });
    }
    const report = JSON.parse(await readFile(output, "utf8"));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok === true ? 0 : 1;
  } catch {
    if (application) await application.close().catch(() => undefined);
    process.stderr.write("工作台 view Electron 冒烟失败：REPORT_UNAVAILABLE\n");
    process.exitCode = 1;
  } finally {
    await rm(compileDir, { recursive: true, force: true });
  }
}
