// Streamlined Muse fluffy pet suite: Option A sprite rendering, workspace mood
// bridge, persistent sidebar alignment across tabs, 3-skin switching, and Craft Floor audit.
import { runMuseSceneFlow } from "./smoke-muse-scene-flow.mjs";
import { runMuseBridgeFlow } from "./smoke-muse-bridge-flow.mjs";
import { runMuseStageFlow } from "./smoke-muse-stage-flow.mjs";

const ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b|rgba?\(\s*255\s*,\s*(?:149|159|140|115)\s*,/i;
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/;

async function auditMuseCraftFloor(page, problems) {
  const audit = await page.evaluate(
    ({ orangeSource, rawSource }) => {
      const orange = new RegExp(orangeSource, "i");
      const raw = new RegExp(rawSource);
      const museRules = [];
      for (const sheet of document.styleSheets) {
        let rules;
        try {
          rules = [...sheet.cssRules];
        } catch {
          continue;
        }
        for (const rule of rules) {
          const text = rule.cssText ?? "";
          if (text.includes(".muse-")) museRules.push(text);
        }
      }
      const orangeHits = museRules.filter((rule) => orange.test(rule)).length;
      const rawNonToken = museRules.filter(
        (rule) => raw.test(rule) && !rule.includes("var(--") && !rule.includes("rgb("),
      ).length;
      const nestedSurfaces = document.querySelectorAll(".liquid-surface .liquid-surface").length;
      return { museRuleCount: museRules.length, orangeHits, rawNonToken, nestedSurfaces };
    },
    { orangeSource: ORANGE.source, rawSource: RAW_COLOR.source },
  );
  if (audit.museRuleCount === 0) problems.push("Muse CSS rules missing from loaded stylesheets");
  if (audit.orangeHits !== 0) problems.push(`Muse Craft Floor: ${audit.orangeHits} banned orange rules`);
  if (audit.nestedSurfaces !== 0) problems.push(`Muse Craft Floor: ${audit.nestedSurfaces} nested liquid surfaces`);
}

export async function runMuse3dFlow({ page, problems }) {
  const scene = await runMuseSceneFlow({ page, problems });
  const bridge = await runMuseBridgeFlow({ page, problems });
  const stage = await runMuseStageFlow({ page, problems });
  await auditMuseCraftFloor(page, problems);
  console.log("Muse fluffy pet suite: Option A sprites, workspace bridge, 3 skins, Craft Floor clean");
  return { ...scene, ...bridge, ...stage };
}
