// Classifies E2E IPC audit entries into real problems. Intentional negative
// paths (bad LLM key, guardrail refusal, in-use asset delete) are expected
// exactly as many times as the flows reported them.
export function collectIpcFailures({
  audit,
  queueGuardrailRefusals = 0,
  assetInUseRefusals = 0,
}) {
  const problems = [];
  let queueBudget = queueGuardrailRefusals;
  let assetBudget = assetInUseRefusals;
  for (const failure of audit) {
    if (failure.channel === "studio:edit" && failure.code === "LLM_AUTH_FAILED") continue;
    if (
      failure.channel === "schedule:queue-next-slot" &&
      failure.code === "SCHEDULE_INVALID" &&
      queueBudget > 0
    ) {
      queueBudget -= 1;
      continue;
    }
    if (failure.channel === "media:delete" && failure.code === "ASSET_IN_USE" && assetBudget > 0) {
      assetBudget -= 1;
      continue;
    }
    problems.push(`ipc failure: ${failure.channel} -> ${failure.code}`);
  }
  return problems;
}
