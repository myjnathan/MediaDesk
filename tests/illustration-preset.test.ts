import assert from "node:assert/strict";
import test from "node:test";
import { coverPresetDocument } from "../apps/desktop/src/main/illustration-preset.ts";

test("built-in cover template produces self-contained drawing code and escapes untrusted model text", () => {
  const preset = coverPresetDocument({ title: "机械臂进化60年", subtitle: "从工厂到身边", badge: "1961 → 2026", theme: "dark-tech" });
  assert.match(preset, /<svg viewBox="0 0 1200 720"/);
  assert.match(preset, /机械臂进化60年/);
  assert.match(preset, /1961 → 2026/);
  assert.match(preset, /linearGradient id="arm"/);
  assert.ok(preset.length < 12_000, "preset is compact enough to avoid large model code generation");
  const hostile = coverPresetDocument({ title: `<img src=x onerror="alert(1)">`, subtitle: `<script>globalThis.x=1</script>`, badge: `"><svg onload=x>` });
  assert.ok(!hostile.includes("<img") && !hostile.includes("<script") && !hostile.includes("<svg onload"));
  assert.match(hostile, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  const light = coverPresetDocument({ title: "浅色封面", theme: "light-editorial" });
  assert.match(light, /#f7f1e6/);
});
