// Workshop-tab E2E flows: layout preset gallery then the on-device style check.
// Keeping them in one entry point avoids growing the main orchestrator past its
// file-size budget.
import { runLayoutPresetsFlow } from "./smoke-layout-presets-flow.mjs";
import { runStyleCheckFlow } from "./smoke-style-check-flow.mjs";

export async function runWorkshopFlows({ page, app, problems }) {
  await runLayoutPresetsFlow({ page, app, problems });
  await runStyleCheckFlow({ page, app, problems });
}
