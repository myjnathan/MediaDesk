export async function runScheduleFlow({ page, app, problems }) {
  // --- Schedule sleep/wake catch-up: single native notification + tab badge
  const overdueDraftId = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("workspace:snapshot", undefined);
    const drafts = result?.ok && Array.isArray(result.data?.drafts) ? result.data.drafts : [];
    return drafts[0]?.id ?? "";
  });
  const overdue = await page.evaluate(
    (draftId) =>
      window.creatorhub.invoke("schedule:create", {
        draftId,
        platform: "xiaohongshu",
        plannedAt: new Date(Date.now() - 3_600_000).toISOString(),
      }),
    overdueDraftId,
  );
  if (!overdue?.ok) problems.push(`overdue schedule:create failed: ${JSON.stringify(overdue)}`);

  await app.evaluate(async () => {
    await globalThis.__mediadeskWakeCatchUp?.();
  });
  let wakeNotifications = await app.evaluate(
    () => globalThis.__mediadeskScheduleNotifications ?? [],
  );
  if (wakeNotifications.length !== 1) {
    problems.push(`expected one catch-up notification, got ${wakeNotifications.length}`);
  } else if (!wakeNotifications[0].itemIds.includes(overdue?.data?.item?.id)) {
    problems.push("catch-up notification did not include the overdue item id");
  }

  await app.evaluate(async () => {
    await globalThis.__mediadeskWakeCatchUp?.();
  });
  wakeNotifications = await app.evaluate(
    () => globalThis.__mediadeskScheduleNotifications ?? [],
  );
  if (wakeNotifications.length !== 1) {
    problems.push(`wake re-fired duplicate notifications: ${wakeNotifications.length}`);
  }

  try {
    await page.waitForFunction(
      () => {
        const badge = document.getElementById("tab-schedule-badge");
        return Boolean(badge) && !badge.hidden && Number(badge.dataset.catchupCount) >= 1;
      },
      undefined,
      { timeout: 15_000 },
    );
  } catch {
    problems.push("schedule catch-up badge did not appear on the tab bar");
  }

  // --- Guardrail precheck: blocked scheduled item moves to attention_needed, never pushes
  const badDraft = await page.evaluate(() =>
    window.creatorhub.invoke("drafts:create", {
      title: "合规测试",
      markdown: "# 合规测试\n\n根治失眠，稳赚不赔",
    }),
  );
  if (!badDraft?.ok) problems.push(`guardrail draft create failed: ${JSON.stringify(badDraft)}`);
  const badDraftId = badDraft?.data?.draft?.id;
  const guardrailItem = await page.evaluate(
    (draftId) =>
      window.creatorhub.invoke("schedule:create", {
        draftId,
        platform: "wechat-mp",
        plannedAt: new Date(Date.now() + 3_600_000).toISOString(),
      }),
    badDraftId,
  );
  const blocked = await page.evaluate(
    (draftId) =>
      window.creatorhub.invoke("studio:push-drafts-batch", {
        draftId,
        platforms: ["wechat-mp"],
      }),
    badDraftId,
  );
  if (!blocked?.ok || blocked.data?.results?.[0]?.status !== "guardrail_blocked") {
    problems.push(`guardrail precheck did not block the push: ${JSON.stringify(blocked)}`);
  }
  const scheduleList = await page.evaluate(() => window.creatorhub.invoke("schedule:list"));
  const attention = scheduleList?.ok
    ? scheduleList.data.items.find((item) => item.id === guardrailItem?.data?.item?.id)
    : null;
  if (
    !attention ||
    attention.status !== "attention_needed" ||
    attention.lastError !== "guardrail_blocked"
  ) {
    problems.push(
      `guardrail precheck did not move the schedule item to attention_needed: ${JSON.stringify(attention)}`,
    );
  }
}
