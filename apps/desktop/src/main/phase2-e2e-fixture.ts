import type { PlatformId } from "../adapters/platforms.ts";
import {
  PHASE2_DRIVER_DEFINITIONS,
  isPhase2DriverPlatform,
} from "../adapters/phase2-drivers.ts";

// Deterministic stand-in for the authenticated Chromium page. Enabled only under
// MEDIADESK_E2E_PHASE2_FIXTURE=1 so the Electron E2E can exercise the real
// phase-2 driver dispatch without a live creator login. The marker comments live
// in buildPhase2DraftDiscoveryScript / buildPhase2DraftFillScript.
export interface Phase2FixtureEvaluation {
  handled: boolean;
  value?: unknown;
}

export function phase2FixtureEvaluation(
  platform: PlatformId,
  url: string,
  script: string,
): Phase2FixtureEvaluation {
  if (!isPhase2DriverPlatform(platform)) return { handled: false };
  if (script.includes("MEDIADESK_PHASE2_DISCOVERY")) {
    const origin = new URL(PHASE2_DRIVER_DEFINITIONS[platform].url).origin;
    return {
      handled: true,
      value: {
        editorUrl: `${origin}/creator/e2e-draft/${platform}`,
        editorHint: `E2E ${platform}`,
      },
    };
  }
  if (script.includes("MEDIADESK_PHASE2_FILL")) {
    return {
      handled: true,
      value: {
        filledTitle: true,
        filledBody: true,
        clickedSave: true,
        savedAsDraft: true,
        remoteDraftId: `e2e-${platform}`,
        editorUrl: url,
      },
    };
  }
  return { handled: false };
}
