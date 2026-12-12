// Shared Muse E2E geometry helpers. The persistent companion overlay springs
// onto the left sidebar slot over ~520 ms; pointer checks must only run once
// the stage is settled, aligned with that slot and fully inside the viewport.

const COMPANION = "[data-muse-companion]";
const STAGE = "[data-muse-stage]";
const COMPANION_SLOT = '[data-muse-slot-id="companion"]';

export async function waitMuseHeroSettled(page, timeoutMs = 8_000) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(
    ({ companionSelector, stageSelector, slotSelector }) => {
      const frame = document.querySelector(companionSelector);
      if (!frame || frame.getAttribute("data-muse-stage-mode") !== "hero") return false;
      const rect = frame.getBoundingClientRect();
      const stage = document.querySelector(stageSelector)?.getBoundingClientRect();
      const slot = document.querySelector(slotSelector)?.getBoundingClientRect();
      if (!stage || !slot) return false;
      return (
        Math.abs(rect.x - slot.x) <= 3 &&
        Math.abs(rect.y - slot.y) <= 3 &&
        Math.abs(rect.width - slot.width) <= 3 &&
        Math.abs(rect.height - slot.height) <= 3 &&
        stage.y >= 0 &&
        stage.y + stage.height <= window.innerHeight
      );
    },
    { companionSelector: COMPANION, stageSelector: STAGE, slotSelector: COMPANION_SLOT },
    { timeout: timeoutMs },
  );
}
