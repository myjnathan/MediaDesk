# MediaDesk Continuous Discovery Report

## EXP-001 — Per-platform queue slots with one-click next-slot scheduling
- Date: 2026-12-07T05:29:31+00:00
- Category: social-scheduling
- Competitor: Buffer (https://buffer.com/pricing)
- Commit: `25321b8`
- Duration: 755s
- Tests: 0
- Summary: Creators currently have to hand-type a datetime for every scheduled draft, so maintaining a consistent posting cadence is tedious and easy to lapse. Borrow Buffer's "Scheduled posts per channel" + "Visual content calendar" queue model: let the user define recurring weekly posting slots per platform, then one-click "加入队列" places a draft into the next open slot (timezone/DST-aware, skipping already-occupied slots) and previews the next three slots. It lives in packages/core/src/schedule (new queue-slots domain) and the React SchedulePane; queuing only writes a scheduled item and still requires the human Draft-First push, so nothing auto-publishes.
