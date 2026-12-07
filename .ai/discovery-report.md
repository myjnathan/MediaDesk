# MediaDesk Continuous Discovery Report

## EXP-001 — Per-platform queue slots with one-click next-slot scheduling
- Date: 2026-12-07T05:29:31+00:00
- Category: social-scheduling
- Competitor: Buffer (https://buffer.com/pricing)
- Commit: `25321b8`
- Duration: 755s
- Tests: 0
- Summary: Creators currently have to hand-type a datetime for every scheduled draft, so maintaining a consistent posting cadence is tedious and easy to lapse. Borrow Buffer's "Scheduled posts per channel" + "Visual content calendar" queue model: let the user define recurring weekly posting slots per platform, then one-click "加入队列" places a draft into the next open slot (timezone/DST-aware, skipping already-occupied slots) and previews the next three slots. It lives in packages/core/src/schedule (new queue-slots domain) and the React SchedulePane; queuing only writes a scheduled item and still requires the human Draft-First push, so nothing auto-publishes.

## EXP-002 — Add WeChat layout preset gallery with fine typography controls
- Date: 2026-12-07T05:44:06+00:00
- Category: cn-creator
- Competitor: 135编辑器 (135editor) (https://www.135editor.com/)
- Commit: `bc843d9`
- Duration: 869s
- Tests: 0
- Summary: MediaDesk's WeChat export currently produces one fixed inline layout, while 135编辑器/壹伴 users expect a template center ('10W+样式/模版一键套用') plus fine typography controls ('字体/字间距/行间距/样式可调', '页边距、字间距'). Add a local layout-preset engine: five structural presets (周刊/极简/杂志/手记/清单) governing headings, quotes, list markers and dividers, with every color pulled from the active design-token theme, plus clamped fine controls (行距、字距、段距、首行缩进、两侧留白、两端对齐) persisted per draft. It lives in packages/core/src/studio/layout-presets.ts consumed by compileWechatHtml and surfaced in the Workshop WeChat panel; it only changes the previewed/copied HTML, never publishes.
