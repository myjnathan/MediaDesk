export function isoAt(year: number, month: number, day: number, hour = 9): string {
  return new Date(year, month - 1, day, hour, 0, 0).toISOString();
}

export function localKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function scheduleItem(
  overrides: Record<string, unknown> & { id: string; draftId: string; platform: string },
): Record<string, unknown> {
  return {
    plannedAt: null,
    status: "draft",
    guardrailPassed: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}
