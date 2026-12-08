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

## EXP-003 — Add on-device style check with click-to-jump writing hints
- Date: 2026-12-07T06:01:22+00:00
- Category: editorial-pkm
- Competitor: iA Writer (https://ia.net/writer)
- Commit: `66fb500`
- Duration: 1032s
- Tests: 0
- Summary: Creators polishing a draft before WeChat/XHS export have no editorial feedback beyond the compliance guardrail, which only blocks sensitive words and length violations. Borrow iA Writer's on-device Style Check: add a deterministic runStyleCheck engine in packages/core/src/studio/style-check.ts that flags clichés ("随着…的发展", "众所周知"), filler ("其实", "基本上", "在一定程度上"), redundant collocations ("再次重申", "提前预告"), over-long sentences, and repeated sentence openers, returning exact markdown source offsets plus text stats (characters, sentences, average length, long-sentence ratio) with no LLM or network calls. It surfaces as a "文风检查" panel beside the Workshop editor: clicking a finding selects the exact span in the draft textarea, and the check can be re-run on demand while compliance guardrail and Draft-First push remain untouched.

## EXP-004 — Add Daily Review to resurface saved draft passages with spaced repetition
- Date: 2026-12-07T06:12:33+00:00
- Category: visual-automation
- Competitor: Readwise (https://readwise.io/)
- Commit: `57dd44d`
- Duration: 666s
- Tests: 0
- Summary: Creators accumulate dozens of drafts, so their strongest paragraphs get buried and are rarely reused. Borrow Readwise's Daily Review: let a creator save any selected passage from the Workshop editor as a review highlight, then surface a small, deterministic spaced-repetition queue (up to 10 due passages, no LLM or network) in the Today pane with 保留 / 已掌握 / 丢开 actions, plus 接着写 which seeds a Draft-First local draft for repurposing. It lives in a new packages/core/src/review domain (SM-2-lite scheduler + storage-backed store) and the TodayPane/EditorPanel, persists to the existing local storage driver, and never pushes or publishes to any platform.

## EXP-005 — Add per-platform copy variants with live limit checks before Draft-First push
- Date: 2026-12-07T06:41:51+00:00
- Category: social-scheduling
- Competitor: Postiz (https://postiz.com/)
- Commit: `56c66ea`
- Duration: 1753s
- Tests: 0
- Summary: Every Draft-First push currently sends the same title and markdown to all targets (verified in studio-handlers-push.ts and MediaDeskRuntime.pushDraftToDrafts), so X truncates long prose, XHS needs a 20-character note title plus hashtags, and WeChat MP has its own title ceiling. Borrow Postiz's per-channel previews ("Each channel gets its own preview so you can tweak copy, media, or hashtags per platform"): let a draft hold editable per-platform variants (title, body, tags/X copy) shown in a new 平台版本 section of the Workshop export panel, with live remaining-character counters and CJK-weighted validation. Push and X-copy resolve the saved variant and fall back to the exact master draft when absent; it lives in a new packages/core/src/studio/channel-variants.ts domain (platform profiles, weighted counting, validation, StorageDriver-backed store) wired through variant IPC into studio:push-drafts/-batch and copyCompliantTweet, and only changes which local text is sent — the human still presses Draft-First push, with no auto-publish or network calls.

## EXP-006 — Add local image material library with folders, tags, dedupe and click-to-insert
- Date: 2026-12-07T07:00:52+00:00
- Category: cn-creator
- Competitor: 壹伴助手 (Yiban) (https://yiban.io/)
- Commit: `32d4c5c`
- Duration: 1135s
- Tests: 0
- Summary: Creators repeatedly dig through Finder for the same 关注图 / 二维码 / 产品图 and re-upload them for every article, while 壹伴's 素材库 lets WeChat operators import, batch-manage and reuse images in one click. Add a local MediaDesk image material library: import images from disk into the vault data dir (SHA-256 content-hash dedupe plus PNG/JPEG/GIF/WebP dimension and byte-size metadata), organize with folders and tags, search, edit alt text, and click-to-insert ![alt](asset://<id>) at the editor caret; pushing resolves asset IDs to local files for the existing MediaUploader. It lives in a new packages/core/src/media domain and a Workshop 素材库 drawer, persists through the existing StorageDriver, and never uploads or publishes on its own — the human still triggers the Draft-First push.

## EXP-007 — Add cross-draft wiki-links with backlinks and unlinked mentions
- Date: 2026-12-07T07:18:23+00:00
- Category: editorial-pkm
- Competitor: Obsidian (https://obsidian.md/help/plugins/backlinks)
- Commit: `b42eaa3`
- Duration: 1046s
- Tests: 0
- Summary: Creators who write series, follow-ups, or recurring columns have no way to see how their drafts reference each other, so related pieces drift apart. Borrow Obsidian's Backlinks panel: parse [[Draft Title]] and [[draftId|label]] wiki-links from draft markdown into a deterministic local link index, and add a 关联 panel beside the Workshop editor listing 链接提及 (drafts linking here) and 未链接提及 (plain-text occurrences of this draft's title), each with a context snippet and click-to-jump to the mentioning draft; a 转为链接 action rewrites a selected plain mention into a wiki-link. It lives in a new packages/core/src/links domain (no LLM or network) served through new links IPC and computed on demand by scanning existing StorageDriver drafts, and it only edits local draft markdown — never schedule, push, or publish.

## EXP-008 — Add selection-based quote share cards with auto-fit CJK typography
- Date: 2026-12-07T07:35:55+00:00
- Category: visual-automation
- Competitor: Ray.so (https://ray.so/)
- Commit: `68cb31b`
- Duration: 1046s
- Tests: 0
- Summary: Creators want to turn a single punchy sentence from a draft into a polished, shareable image for 朋友圈/微博/小红书 covers, but MediaDesk only exports the whole article as 3:4 carousel pages — there is no single highlight card, no aspect-ratio choice, no author attribution, and no auto-fit typography. Borrow Ray.so's "Create beautiful images of your code" treatment: add a selection-based 金句卡片 generator that takes the editor selection (or a quoted passage) plus optional author/source and renders one deterministic card in square (1080×1080), 4:5 (1080×1350), 9:16 (1080×1920) or link (1200×630) ratios with clamped padding presets, alignment, a quote mark, and CJK-aware auto-fit line breaking that shrinks to fit and ellipsizes overflow. It lives in a new packages/core/src/studio/quote-card.ts domain rendered through the existing card-capture.ts BrowserWindow capturePage pipeline; every color resolves from design-tokens via resolveStudioTheme (no literal hex/rgb), and 保存到素材库 stores the PNG in the EXP-006 image library — it only writes local images and never pushes or publishes, so Draft-First is preserved.

## EXP-009 — Add evergreen recycling library that refills open queue slots
- Date: 2026-12-07T07:55:59+00:00
- Category: social-scheduling
- Competitor: MeetEdgar (with Hypefury Autoplug and SocialBee recycling as adjacent benchmarks) (https://meetedgar.com/)
- Commit: `0bee76a`
- Duration: 1198s
- Tests: 0
- Summary: Creators accumulate proven drafts that deserve to resurface, but MediaDesk's queue (EXP-001) only places new drafts and nothing helps re-promote past winners like MeetEdgar's "Limitless content library" / Hypefury "Autoplug" / SocialBee recycling. Add a local 常青库: mark drafts as evergreen per platform with a clamped cooldown interval (e.g. 7–365 days), then a 回收补位 action deterministically selects the least-recently-recycled eligible drafts and fills open weekly queue slots with normal scheduled items via the existing listOpenSlots/queue config, recording lastQueuedAt and recycleCount. It lives in a new packages/core/src/schedule/{evergreen,evergreen-store}.ts domain persisted through StorageDriver and surfaces in the SchedulePane; it only creates Draft-First schedule items and never pushes or publishes, so a human still triggers every push.

## EXP-010 — Add on-device headline score & clickbait-safe rewrite hints
- Date: 2026-12-07T08:07:32+00:00
- Category: cn-creator
- Competitor: 壹伴助手 (Yiban) (https://yiban.io/)
- Commit: `488a98b`
- Duration: 688s
- Tests: 0
- Summary: 公众号 creators live and die by 打开率, yet MediaDesk only checks body prose (文风检查, EXP-003) and per-platform copy length (平台版本, EXP-005); the draft title itself gets no quality feedback, while 壹伴's "AI标题评分" sets the expectation of a score plus concrete rewrite advice. Add a deterministic, on-device 标题评分 engine in packages/core/src/studio/title-score.ts that scores a title 0–100 across CJK-aware length, presence of concrete numbers, curiosity/question hooks, keyword front-loading, punctuation abuse, and 标题党/诱导性词, returning a dimension breakdown plus ordered, actionable rewrite hints (e.g. 加入具体数字, 缩短到 20 字内, 去掉诱导词) with exact source spans for any flagged phrase. It surfaces as a live 标题评分 panel beside the Workshop editor that re-scores as the title changes, with every color resolved from design-tokens and no LLM or network calls; it only reads and optionally edits local draft title text, so Draft-First push stays untouched.

## EXP-011 — Add on-device daily writing goals with deadline pacing and streaks
- Date: 2026-12-07T08:38:09+00:00
- Category: editorial-pkm
- Competitor: Ulysses (https://ulysses.app/)
- Commit: `3cc0e44`
- Duration: 1833s
- Tests: 0
- Summary: Creators draft in MediaDesk for hours but have no sense of daily output or whether a piece will land before its deadline, while Ulysses users lean on "Set deadlines & daily goals and monitor your writing behavior." Add a fully local 写作目标 engine that counts CJK-aware words (each CJK character = 1, each Latin word = 1), records the positive word delta of every draft save into a per-day activity log, and computes today's progress toward a user-set daily target, the current writing streak, and per-draft deadline pace (days left and required words/day). It surfaces as a 写作目标 section in Today (progress bar, daily target editor, streak badge, deadline list) and a compact pace line for the open draft in the Workshop editor; it reads and writes only local draft metadata and goal records through the existing StorageDriver, with no LLM, network, schedule, push, or publish calls.

## EXP-012 — Add newsletter email edition export with email-safe HTML and .eml preview
- Date: 2026-12-07T08:56:39+00:00
- Category: visual-automation
- Competitor: Ghost (with Substack as adjacent benchmark) (https://docs.ghost.org/newsletters/)
- Commit: `ff4b2b7`
- Duration: 1104s
- Tests: 0
- Summary: Creators who syndicate a MediaDesk draft to a newsletter have only the WeChat inline layout (EXP-002) and XHS/quote cards, none of which survive email clients; Ghost ships newsletters as "a beautiful HTML template that is standardised for most popular email clients" and Substack exposes custom email CSS/headers/footers. Add a local 邮件通讯 edition: a deterministic compiler that turns the draft into email-safe HTML (presentation tables, 600px max width, fully inline CSS derived from the active StudioTheme token map, hidden preheader, web-safe CJK font stack, dark-mode-safe colors), a plain-text alternative, a subject/preheader pair, and an RFC-822 .eml with multipart/alternative + multipart/related CID attachments resolved from the EXP-006 image library, previewed at 600px and 375px. It lives in packages/core/src/studio/newsletter.ts behind studio:newsletter-preview/export IPC and a Workshop 邮件通讯 panel; it only writes local .html/.eml files and never sends, pushes, or publishes, so Draft-First is preserved.

## EXP-013 — Add local post performance log & weekly takeaways that tune queue slots
- Date: 2026-12-07T09:13:20+00:00
- Category: social-scheduling
- Competitor: Buffer (Insights + Weekly Takeaways) (https://buffer.com/analytics)
- Commit: `ba36a02`
- Duration: 997s
- Tests: 0
- Summary: After a human completes a Draft-First push, MediaDesk records nothing about what worked, so queue slots and cadence never improve. Borrow Buffer Insights + Weekly Takeaways ("turn your results into clear suggestions you can act on in a click"): add a local 表现记录 that attaches views/likes/comments/saves to any completed scheduled item, then deterministic on-device rules compute engagement rate, best weekday×hour buckets with a minimum-sample guard, paused weekdays in the queue, and per-platform comparisons. It surfaces as a 本周复盘 section in Today and a 表现 heatmap plus quick-log on completed items in Schedule, and each takeaway's 采纳时段 merges the recommended slot into the existing EXP-001 queue config. All data stays local with no scraping or network calls; it only writes metrics and queue config and never pushes or publishes, so Draft-First is preserved.

## EXP-014 — Add WeChat cover composer with paired 2.35:1 and 1:1 crops
- Date: 2026-12-07T09:30:21+00:00
- Category: cn-creator
- Competitor: 135编辑器 (135editor) (https://www.135editor.com/)
- Commit: `659fa31`
- Duration: 1015s
- Tests: 0
- Summary: Every WeChat MP draft needs a cover, yet the WeChat driver currently sends cover_url0 empty and MediaDesk has no way to produce one; 135编辑器's template center advertises 封面图/海报长图 as part of its one-click template suite. Add a local 公众号封面 composer: pick a base image from the EXP-006 素材库 (or use a token-colored gradient fallback), set the draft title/subtitle, alignment, scrim strength and a focal point, and deterministically render the paired 2.35:1 (1080×460) 首图 and 1:1 (1080×1080) 方形封面 with CJK-aware auto-fit and focal-point-anchored crops that keep the subject in frame. It lives in packages/core/src/studio/cover.ts behind studio:cover-render/studio:cover-save IPC, reuses the card-capture BrowserWindow and 素材库, previews both ratios plus a WeChat feed-card mock in the Workshop 封面 panel, and only writes local PNGs — it never uploads, pushes, or publishes, so Draft-First is preserved.

## EXP-015 — Add local draft version history with snapshots, diff preview and restore
- Date: 2026-12-07T09:45:12+00:00
- Category: editorial-pkm
- Competitor: Notion (page version history), with Obsidian File recovery as an adjacent benchmark (https://www.notion.com/help/duplicate-delete-and-restore-content)
- Commit: `e95e225`
- Duration: 886s
- Tests: 0
- Summary: MediaDesk persists only the latest draft content, so a bad AI rewrite, an accidental save, or a slash-and-rewrite session permanently destroys earlier prose; the existing undo stack is in-memory and dies with the session. Borrow Notion's Version history (with Obsidian File recovery as an adjacent benchmark): persist per-draft snapshots automatically on every explicit save and immediately before AI hunks are applied, deduped by content hash and pruned under a clamped retention policy, then expose a 版本历史 panel in the Workshop editor that lists versions newest-first with word deltas and source badges, previews any version against the current draft using the existing diffParagraphs hunks, and offers 恢复此版本 which first snapshots the current state (reversible restore) before writing the older markdown back. It lives in a new packages/core/src/history domain behind studio:history-* IPC, reuses the existing StorageDriver and design tokens, and only reads/writes local draft content — no push, publish, or network calls, so Draft-First is preserved.

## EXP-016 — Add Ray.so-style code snippet cards with local syntax highlighting
- Date: 2026-12-07T09:58:07+00:00
- Category: visual-automation
- Competitor: Ray.so (https://ray.so/)
- Commit: `3d538e0`
- Duration: 769s
- Tests: 0
- Summary: Technical creators publishing to WeChat/XHS constantly need polished screenshots of code, but MediaDesk has no way to produce one: the 金句卡片 only renders prose, WeChat inline HTML strips code styling, and creators currently copy drafts out to ray.so. Borrow Ray.so's "Create beautiful images of your code": a new selection action 生成代码卡片 in the Workshop editor turns the selected fenced block (or selection) into a deterministic code card with a dependency-free local tokenizer (JS/TS/JSON/CSS/HTML/Shell/Python/Go/plain), optional line numbers, macOS window chrome, filename label, padding presets, and light/dark themes drawn exclusively from STUDIO_THEMES tokens — long lines wrap only at token boundaries and never mid-token. It lives in packages/core/src/studio/code-card.ts + code-highlight.ts behind studio:code-card-render/save IPC (contract 91→93 channels), previewed at exact pixel size in a CodeCardPanel, with 导出 PNG and 保存到素材库 reusing the offscreen card-capture and the EXP-006 content-hash media library (folder 代码卡片). Render and save only write local PNGs; no push, publish, schedule, or network call is ever made, so Draft-First is preserved.

## EXP-017 — Add local X thread composer with smart splitting and per-post preview
- Date: 2026-12-07T10:34:10+00:00
- Category: social-scheduling
- Competitor: Typefully (https://support.typefully.com/en/articles/8717699-twitter-x-posting-limitations)
- Commit: `39629d6`
- Duration: 2158s
- Tests: 0
- Summary: Creators with long-form drafts must hand-cut text into a chain of X posts, while MediaDesk's X flow (EXP-005 variants plus copyCompliantTweet) only validates and copies one post. Borrow Typefully's thread-composing model, whose docs confirm threads of up to 50 posts with per-post character limits enforced before scheduling: add a deterministic on-device thread splitter that turns the current draft (or selected range / saved X variant) into ordered thread posts, splitting only at paragraph -> sentence -> clause -> word boundaries with X-weighted counting (CJK = 2, URL = 23), a configurable limit (default 280, optional 25,000 long-form), an optional counted '1/7' numbering prefix, and per-post edit/merge/split/reorder plus copy-whole-thread. It lives in packages/core/src/studio/thread-split.ts behind a studio:thread-plan IPC channel and a Workshop ThreadComposerPanel, and only writes local plan state / clipboard text, never pushing, scheduling, or publishing, so Draft-First is preserved.

## EXP-018 — Add multi-image collage composer for WeChat & XHS grids
- Date: 2026-12-07T10:57:48+00:00
- Category: cn-creator
- Competitor: 135编辑器 (135editor) — 图片拼图 / 导出高清长图 (https://www.135editor.com/)
- Commit: `01d0eb2`
- Duration: 1413s
- Tests: 0
- Summary: 公众号/XHS creators constantly need multi-image layouts — 九宫格图文, 2×2 对比图, 竖排长图 — but MediaDesk can only produce single quote/code cards and covers, so creators assemble grids by hand in 秀米/135编辑器's 图片拼图. Add a local 图文拼版 composer: pick 2–9 images from the EXP-006 素材库 and a layout (九宫格 3×3, 四宫格 2×2, 双列/三列, 横排, 竖排长图); a deterministic grid engine computes non-overlapping cell rectangles honoring canvas ratio (XHS 3:4 1080×1440, square 1080×1080, or auto-height), clamped gutter/padding, per-cell cover/contain fit with focal-point anchoring (reusing cover.ts crop logic), optional captions and token-derived rounded corners/background. It renders through the existing offscreen card-capture BrowserWindow and saves PNGs into the EXP-006 library (folder 拼版), previewed in a new Workshop 拼版 panel; it only writes local images — never uploads, pushes, or publishes, so Draft-First is preserved.

## EXP-019 — Add document outline with section navigation, word counts and drag reorder
- Date: 2026-12-07T11:07:27+00:00
- Category: editorial-pkm
- Competitor: Obsidian (Outline core plugin) (https://obsidian.md/help/plugins/outline)
- Commit: `14d5eae`
- Duration: 573s
- Tests: 0
- Summary: Long-form WeChat/XHS drafts in MediaDesk run thousands of characters, but the Workshop editor offers no structural map, so creators scroll blindly to revise or reorder sections. Borrow Obsidian's Outline core plugin, which "lists the headings in the active note," jumps to a heading on click, and rearranges sections by dragging headings: add a deterministic 大纲 panel that parses ATX headings (skipping fenced code and frontmatter), shows indented heading levels with per-section CJK-aware word/character counts, scrolls and selects the exact heading span on click, and reorders whole heading blocks (heading plus body up to the next same-or-higher heading) via drag. It lives in a new packages/core/src/studio/outline.ts domain behind studio:outline IPC and a new Workshop OutlinePanel beside EditorPanel; it only reads and rewrites local draft markdown, with no LLM, network, schedule, push, or publish call, so Draft-First is preserved.

## EXP-020 — Add screenshot mockup composer with device frames and platform canvases
- Date: 2026-12-07T11:21:38+00:00
- Category: visual-automation
- Competitor: Shots.so (https://shots.so/)
- Commit: `c727d0b`
- Duration: 847s
- Tests: 0
- Summary: Creators showcasing apps, charts, or product shots for WeChat/XHS/X must currently copy images into Shots.so-style device mockups by hand, because MediaDesk can render text/code cards, collages, and covers but cannot frame an arbitrary screenshot. Add a local 截图样机 composer: pick one image from the EXP-006 素材库, then place it inside a deterministic browser-window, iPhone, MacBook, X-post, or WeChat article frame on a token-derived gradient/solid background with clamped padding, corner radius, shadow, optional focal-point crop, URL/caption text, and square / XHS 3:4 / story 9:16 / link 1.91:1 canvases. It lives in a new packages/core/src/studio/mockup.ts domain rendered through the existing offscreen card-capture pipeline behind studio:mockup-render/save IPC, previewed in a Workshop 样机 panel, and saved as a PNG into the 素材库 folder 截图样机 (content-hash dedupe). It only reads local assets and writes local PNGs — no upload, push, schedule, or publish, so Draft-First is preserved.

## EXP-021 — Add visual feed grid planner with drag reorder and cover overrides
- Date: 2026-12-07T11:36:39+00:00
- Category: social-scheduling
- Competitor: Later (Visual Planner) (https://later.com/features/visual-planner/)
- Commit: `bce3ed1`
- Duration: 896s
- Tests: 0
- Summary: After scheduling a week of posts, creators cannot see how their XHS/Douyin/X/WeChat-MP profile will look to followers, so clashing or repetitive covers only surface after publishing; Later's Visual Planner promises "See your profile the way your followers will" and a drag-and-drop reorder of upcoming scheduled posts. Add a deterministic 主页预览 panel in Schedule that renders a platform's upcoming scheduled items in that platform's real profile layout (XHS 3-column 3:4 grid, X 3-column media grid, Douyin 2-column grid, WeChat MP history list with 2.35:1 covers), resolving each tile's cover from an explicit 素材库 override, else the first asset:// image in the draft markdown, else a token-styled title card. Dragging a tile swaps only the plannedAt values among scheduled items (slot times stay occupied, content moves), and a cover picker persists overrides through StorageDriver; everything stays local, rewrites only local schedule/plan state, and never pushes or publishes, so Draft-First is preserved.

## EXP-022 — Add WeChat interactive SVG blocks: slide gallery, click-to-reveal, tap popup
- Date: 2026-12-07T12:00:22+00:00
- Category: cn-creator
- Competitor: 135编辑器 (135editor) (https://www.135editor.com/)
- Commit: `11837be`
- Duration: 1417s
- Tests: 0
- Summary: WeChat creators expect the "SVG动效" that 135编辑器 sells ("滑动、弹窗、点击展开等炫酷交互效果"), but MediaDesk's WeChat export (compileWechatHtml) emits only static inline styles, so articles feel flat next to competitors'. Add a local 互动组件 composer in the Workshop WeChat panel: creators assemble deterministic interactive blocks — a 2–9 image 滑动图集 (scroll-snap strip with captions and dots drawn from the EXP-006 素材库), a 点击展开 reveal (headline bar plus hidden body), and a 点击弹窗 note card — generated as script-free inline SVG/SMIL and scroll-snap HTML whose colors resolve only from StudioTheme tokens and whose text/attributes are escaped. Blocks are persisted per draft through StorageDriver and appended by compileWechatHtml (new packages/core/src/studio/wechat-interactive.ts behind a studio:wechat-interactive IPC), so copying/pasting into WeChat keeps working while Draft-First is preserved — no push, publish, network, or LLM call.

## EXP-023 — Add reusable draft template library with variable auto-expansion
- Date: 2026-12-07T12:22:28+00:00
- Category: editorial-pkm
- Competitor: Obsidian (Templates core plugin) (https://obsidian.md/help/plugins/templates)
- Commit: `b97c954`
- Duration: 1321s
- Tests: 0
- Summary: Creators who publish recurring formats (weekly roundups, product reviews, tutorials, 书单) retype the same headings, intro, CTA and 关注引导 for every draft, and MediaDesk has no reusable structures. Borrow Obsidian's Templates core plugin, which inserts predefined snippets and expands {{title}}, {{date}} and {{time}} with optional custom formats at the cursor: add a local 模板库 where creators save any draft as a template or author one, supporting {{title}}, {{date}}, {{time}}, {{date:YYYY年MM月DD日}} (a small local Moment-style token subset, no new dependency), {{weekday}}, {{platform}}, {{cursor}} and {{selection}} for wrapping the current selection. A deterministic resolver expands variables in a fixed IANA timezone, leaves unknown tokens untouched while reporting them, and previews the result; templates persist through StorageDriver behind new templates IPC and surface as a 模板库 panel plus 从模板新建 / 插入模板 actions in Workshop. It only creates or edits local draft markdown (reusing drafts:create) and never schedules, pushes or publishes, so Draft-First and the offline guarantee hold.

## EXP-024 — Add CSV-driven bulk card generation with column mapping and ZIP export
- Date: 2026-12-07T12:36:13+00:00
- Category: visual-automation
- Competitor: Canva (Bulk Create) (https://www.canva.com/help/bulk-create/)
- Commit: `f35c90b`
- Duration: 820s
- Tests: 0
- Summary: Creators who publish listicles, 书单, 榜单, speaker cards, or product comparisons currently hand-produce each XHS 3:4 card one at a time even though the content is a simple table. Borrow Canva Bulk Create's spreadsheet-to-design model: import a CSV (or paste a Markdown table), map columns such as 标题/正文/署名 to the card template, preview the generated cards in a grid, and deterministically render one card per row with CJK auto-fit, de-duplicated filenames, and a manifest, then export a ZIP or save the PNGs into the EXP-006 素材库. It lives in a new packages/core/src/studio/bulk-create.ts domain behind studio:bulk-* IPC and a Workshop 批量卡片 panel, reusing the offscreen card-capture and ZIP pipeline; it only writes local images and never uploads, pushes, schedules, or publishes, so Draft-First is preserved.

## EXP-025 — Add content category mix planner with balance targets and gap suggestions
- Date: 2026-12-07T13:03:47+00:00
- Category: social-scheduling
- Competitor: SocialBee (Content Categories + category-based posting plans) (https://socialbee.com/features/)
- Commit: `ab8d190`
- Duration: 1649s
- Tests: 0
- Summary: Creators rely on MediaDesk's queue slots (EXP-001) to keep a cadence, but they have no way to see whether the upcoming week is editorially balanced — a run of product promos with no 干货/tutorial, or a category that never gets scheduled. SocialBee's content-category model ("Categorize your posts into folders based on topics"; "category-based SocialBee calendar") makes each post carry a topic and drives a category-based posting plan. Add a local 内容配比 planner: define per-platform categories with target shares (e.g., 干货 40% / 产品 30% / 日常 20% / 互动 10%), tag drafts and scheduled items with a category, and compute a deterministic next-7/30-day report of actual vs target mix with per-category counts, deltas, over/under-represented flags and a balance score; a 补充建议 action names the most under-represented category and, where open queue slots exist, offers to fill them with eligible drafts of that category. It lives in a new packages/core/src/schedule/content-mix{,-store}.ts domain persisted through StorageDriver behind schedule:content-mix-* IPC and a 内容配比 section in the Schedule pane, and it only writes Draft-First ScheduleItems — the human still triggers every push, with no auto-publish or network calls.

## EXP-026 — Add WeChat link footnotes with numbered citation list
- Date: 2026-12-07T13:19:29+00:00
- Category: cn-creator
- Competitor: Doocs MD (doocs/md footnote support) (https://github.com/doocs/md/pull/1442)
- Commit: `10a0040`
- Duration: 937s
- Tests: 0
- Summary: 微信公众号不会把正文中的外部链接渲染成可点击跳转，读者看到的只是死链；MediaDesk 的 compileWechatHtml 目前按原样输出 <a href>（wechat-theme.ts），复制进公众号后引用来源就失效了。借鉴 Doocs MD 的脚注支持（上标引用 + 文末编号列表，并以微信可渲染的内联样式输出），为公众号导出增加确定性的「链接转脚注」：把正文中的外部 http(s) 链接替换为上标 [n] 引用并在文末生成「引用链接」编号列表，同一 URL 复用编号，mp.weixin.qq.com 站内链接保持可点击，代码块/图片/行内代码不处理，标签与 URL 做 HTML 转义。它作为 packages/core/src/studio/wechat-footnotes.ts 新域接入 compileWechatHtml 与复制/预览链路（studio:wechat-theme、studio:copy-wechat），在 Workshop 公众号面板提供开关与脚注列表预览，按草稿持久化；所有颜色取自 TokenMap，只改本地 HTML/剪贴板文本，绝不推送或发布。

## EXP-027 — Add CSV/Markdown content-calendar bulk scheduler with row preview & upsert
- Date: 2026-12-08T01:20:55+00:00
- Category: social-scheduling
- Competitor: Hypefury ("Bulk upload from CSV" beside its approval-gated queue) (https://hypefury.com/)
- Commit: `a56d85e`
- Duration: 1617s
- Tests: 0
- Summary: Creators who plan a month of 选题 in a spreadsheet or a Notion/飞书 table must currently recreate each scheduled draft by hand in MediaDesk, one at a time. Hypefury advertises "Bulk upload from CSV" next to its approval-gated queue ("Nothing goes out without your OK"); bring that model into a fully local 批量排期 importer: paste a CSV or a Markdown table pulled from Notion/Docs (日期, 时间, 平台, 标题, 正文, 分类, 标签, 封面, 外部ID) and get a row-by-row preview that parses dates in a chosen IANA timezone, maps platform aliases to the eight DraftTargetPlatforms, validates per-platform title/body length with the EXP-005 profiles, detects duplicates and slot collisions, routes rows without a time to the next open EXP-001 queue slot, and idempotently updates already-imported rows when they carry a stable 外部ID. It lives in a new packages/core/src/schedule/bulk-import.ts domain persisted through StorageDriver behind schedule:bulk-import-preview/apply IPC and a 批量排期 section in the Schedule pane; importing writes only local drafts and status 'scheduled' ScheduleItems and never pushes or publishes, so Draft-First is preserved.

## EXP-028 — Add local marketing-node calendar with festival, solar-term and queue seeding
- Date: 2026-12-08T01:47:24+00:00
- Category: cn-creator
- Competitor: 135编辑器 (135editor 营销日历) (https://www.135editor.com/schedules/calendar/f718cebb39233bcebfa70df6d26c1667)
- Commit: `2afaf00`
- Duration: 1586s
- Tests: 0
- Summary: Creators plan seasonal posts (春节, 中秋, 二十四节气, 双11) from memory or scattered spreadsheets, so 节日营销 nodes are missed or started too late. Borrow 135editor's 营销日历: add a fully local 营销节点日历 that computes fixed festivals, Chinese lunar festivals via the built-in `Intl` Chinese calendar, and a bundled 二十四节气 table for the next 12 months in the configured IANA timezone, showing countdown and 未开始/准备中/今天 status from each node's lead time. From any node, 以节点新建草稿 expands an existing EXP-023 template with `{{date}}` set to the node date, and 排期到队列 places that draft into the last open EXP-001 slot strictly before nodeDate − leadDays. It lives in a new `packages/core/src/marketing-calendar` domain behind `calendar:*` IPC, surfaced as a Today pane 营销日历 section and a Schedule pane node strip; it only writes local drafts and scheduled items and never pushes or publishes, so Draft-First is preserved.

## EXP-029 — QUARANTINED — (discovery failed)
- Date: 2026-12-08T01:50:44+00:00
- Duration: 197s
- Reason: discover agent failed: session_id":"7e05277e-d1c7-4ea3-86da-6cdaa74b5a54","total_cost_usd":2.0152390000000002,"usage":{"input_tokens":86447,"cache_creation_input_tokens":0,"cache_read_input_tokens":1682688,"output_tokens":22091,"server_tool_use":{"web_search_requests":0,"web_fetch_requests":0},"service_tier":"standard","cache_creation":{"ephemeral_1h_input_tokens":0,"ephemeral_5m_input_tokens":0},"inference_geo":"","iterations":[],"speed":"standard"},"modelUsage":{"deepseek-v4.1-flash-1017":{"inputTokens":98048,"outputTokens":25567,"cacheReadInputTokens":1771648,"cacheCreationInputTokens":0,"webSearchRequests":0,"costUSD":2.0152390000000002,"contextWindow":200000,"maxOutputTokens":32000}},"permission_denials":[{"tool_name":"Bash","tool_use_id":"call_00_ehh5ffw38y3eltvhnm36l8wh","tool_input":{"command":"ls /Users/beansmac/Documents/Codemylife/creatorhub-desktop/apps/desktop/src/renderer-react/domain; echo ---; sed -n 1,60p /Users/beansmac/Documents/Codemylife/creatorhub-desktop/apps/desktop/src/renderer-react/stores/style-check* 2>/dev/null; grep -rn \"localStorage\" /Users/beansmac/Documents/Codemylife/creatorhub-desktop/apps/desktop/src/renderer-react | head; echo ---; grep -n \"Cmd\\|metaKey\\|shiftKey\" /Users/beansmac/Documents/Codemylife/creatorhub-desktop/apps/desktop/src/renderer-react/use-tab-shortcuts.ts","description":"Inspect renderer domain helpers, persistence, shortcuts"}}],"fast_mode_state":"off","uuid":"e483099a-27c5-4b76-a491-8c643f9f2044","errors":["Reached

## EXP-030 — Add local automation rules that chain checks, cards and queueing on save
- Date: 2026-12-08T02:33:02+00:00
- Category: visual-automation
- Competitor: n8n (https://docs.n8n.io/workflows/)
- Commit: `729830c`
- Duration: 2538s
- Tests: 0
- Summary: Creators repeat the same post-save chores for every draft — run 文风检查/标题评分, render a 3:4 金句卡片 or cover, and place it into a queue slot — yet MediaDesk exposes these only as separate manual panels. Borrow n8n's model of a workflow as "a collection of nodes connected together to automate a process" started by a trigger: add a fully local 自动化流程 engine where a rule binds the 草稿保存 trigger to an ordered, whitelisted chain of existing local actions (guardrail/style/title checks, render quote card / cover / code card into the EXP-006 素材库, compile the WeChat preview, schedule into the next open EXP-001 queue slot), with platform/category/keyword conditions, a dry-run preview, content-hash dedupe and an execution log. It lives in a new packages/core/src/automation domain persisted through StorageDriver, hangs off the single runtime.saveDraft funnel, and surfaces as an 自动化 panel in Workshop. Push/publish nodes are rejected at schema validation, so rules can only produce local artifacts and Draft-First schedule items — a human still presses every push.

## EXP-031 — Add per-platform UTM link tagging with local preview before Draft-First push
- Date: 2026-12-08T03:14:01+00:00
- Category: social-scheduling
- Competitor: Metricool (Planner UTM builder) (https://metricool.com/utm-parameters/)
- Commit: `4914406`
- Duration: 2456s
- Tests: 0
- Summary: Creators push the same outbound links to X, 小红书, 抖音, WeChat and newsletters but cannot attribute traffic, so they either hand-append UTM parameters or forget them entirely. Borrow Metricool's Planner UTM builder, which automatically adds Source/Medium/Campaign to a post's URL: add a fully local 链接追踪 engine with saved per-platform UTM presets (source/medium plus editable campaign/term/content), a link-by-link before/after preview in the Workshop, and deterministic tagging applied to the outbound Draft-First push/copy payload that merges existing query parameters, preserves fragments, percent-encodes CJK, and skips asset://, relative, mailto: and pure-anchor links. It lives in packages/core/src/studio/utm.ts behind studio:utm-* IPC and a 链接追踪 panel, never mutates the master draft markdown, and makes no network calls, so Draft-First is preserved.

## EXP-032 — Add on-device smart illustration suggestions matching draft sections to images
- Date: 2026-12-08T03:38:53+00:00
- Category: cn-creator
- Competitor: 135编辑器 (135editor) — AI排版 / 智能配图 (https://www.135editor.com/)
- Commit: `a2c7799`
- Duration: 1489s
- Tests: 0
- Summary: Creators who publish to WeChat and XHS typically have a stocked 素材库 (EXP-006) but still hand-hunt through Finder for the right image for every section, while 135editor's AI排版 advertises 智能配图 alongside automatic typesetting. Add a fully local, deterministic 智能配图 engine that parses the draft into sections with the existing outline parser, tokenizes CJK headings/body and asset tags/alt text/file names/folders, and ranks library images per section by keyword overlap and platform aspect fit (landscape for WeChat body, 3:4 for XHS, at least 2.35:1 for the WeChat cover), explaining each pick, penalizing repeated assets and clamping the suggestion count. It surfaces as a Workshop 智能配图 panel where the creator accepts individual or all suggestions, inserting asset:// image markdown at section end boundaries through the existing media insertion funnel. It only reads local library metadata and edits local draft markdown — no LLM, network, upload, push, schedule, or publish — so Draft-First is preserved.

## EXP-033 — QUARANTINED — Add ⌘K command palette with fuzzy draft quick-switcher and quick actions
- Date: 2026-12-08T04:00:43+00:00
- Duration: 1307s
- Reason: final verdict=REJECT, verify rc=1
> node scripts/build-desktop.mjs && electron-vite build

Built dist/packages cleanly (server, dsh-plugin, iPhone PWA).
vite v8.4.1 building ssr environment for production...
transforming...
✓ 249 modules transformed.
rendering chunks...
dist/electron-vite/main/index.mjs  824.31 kB

✓ built in 72ms
vite v8.4.1 building ssr environment for production...
transforming...
✓ 66 modules transformed.
rendering chunks...
dist/electron-vite/preload/index.cjs  9.71 kB

✓ built in 8ms
vite v8.4.1 building client environment for production...
transforming...
✓ 2422 modules transformed.
rendering chunks...
dist/electron-vite/renderer/index.html                     0.65 kB
dist/electron-vite/renderer/design-tokens.css              3.90 kB
dist/electron-vite/renderer/assets/index-DH0tWFOq.css    111.68 kB
dist/electron-vite/renderer/assets/index-J_BN1Sqj.js   2,490.46 kB

✓ built in 235ms
[7/8] Running Playwright Electron E2E smoke...
Muse 3D scene: webgl backend, non-blank 4.2%, orbit 2.20→0.01 on release
Muse workspace bridge: poke, pet, typing, ZIP export, alert expiry, agent think/abort, inactivity sleep
Muse cross-pane stage: one persistent figurine (hero/dock/corner spring morph, mood preserved), radial ring mood preview 4 s, pet/poke, Motion Studio expand, dock/minimize cycle, Craft Floor clean
Muse Motion Studio: 9/9 graph nodes, 36/36 edges, nine-state deck drives every mood, finish fingerprints 3138570773/3491539894/3171456990, orbit-lock 2.01→2.01

## EXP-034 — Add data-driven chart cards with CSV/table import and SVG rendering
- Date: 2026-12-08T04:28:11+00:00
- Category: visual-automation
- Competitor: Canva (Charts / data-driven graphs) (https://www.canva.com/graphs/)
- Commit: `a6a2505`
- Duration: 1644s
- Tests: 0
- Summary: Creators posting 数据分享/复盘/榜单 content keep their numbers in a spreadsheet, but MediaDesk can only render text, code, quote, collage and mockup cards, so they screenshot Excel to make a shareable 数据图. Borrow Canva Charts ("Add your data or information"; "Switch between chart types ... without losing your data"; "link your chart to a CSV, TSV, or XSLX file"): add a fully local 数据图表卡片 composer that accepts pasted CSV or a Markdown table, maps 类别/数值 (plus an optional 系列 dimension), and deterministically renders a 柱状 / 横向条形 / 折线 / 饼图 / 环形 card with title, subtitle, source line, number formatting (千分位/百分比/单位), a legend and CJK-aware label truncation, on XHS 3:4 (1080×1440), square (1080×1080) or 16:9 (1080×608) canvases whose every series color is derived only from the active StudioTheme TokenMap. It lives in a new packages/core/src/studio/chart-card.ts domain behind studio:chart-card-render/studio:chart-card-save IPC, rendered through the existing offscreen card-capture pipeline and saved into the EXP-006 素材库 (folder 图表卡片, content-hash dedupe), previewed in a Workshop 数据图表 panel; it only writes local PNGs and never uploads, pushes, schedules or publishes, and makes no LLM or network calls, so Draft-First is preserved.

## EXP-035 — Add local idea inbox with idea-to-draft kanban and queue handoff
- Date: 2026-12-08T04:48:51+00:00
- Category: social-scheduling
- Competitor: Buffer (Create / Ideas) (https://buffer.com/ideas)
- Commit: `95628d9`
- Duration: 1237s
- Tests: 0
- Summary: Creators lose sparks before they ever reach the editor: ideas live in Notes, WeChat messages to self, or get retyped later, and MediaDesk's workflow only starts at the draft editor. Borrow Buffer's Create/Ideas scratchpad ("Dream up, gather, and polish your content ideas in one place"; tag posts by theme, kanban "from idea to publish"): add a fully local 灵感收件箱 that quick-captures an idea (title, optional note/link, tags), supports CJK-aware tag filtering and search, and moves it through a 灵感 → 草稿 → 已排期 kanban. 转为草稿 creates a local draft through the existing drafts:create funnel and links it back, while 排期 hands it to the EXP-001 next-open-slot queue as a normal scheduled item; nothing is pushed or published, so Draft-First is preserved.

## EXP-036 — Add local WeChat article HTML import with image harvesting
- Date: 2026-12-08T05:10:26+00:00
- Category: cn-creator
- Competitor: 壹伴助手 (Yiban) — 素材采集/导入HTML (https://yiban.io/)
- Commit: `6227c2b`
- Duration: 1292s
- Tests: 0
- Summary: Creators routinely repurpose previously published 公众号 articles (for XHS/户外版/合集) and migrate drafts out of 135编辑器/秀米, but MediaDesk can only pull via external MCP, so old articles must be retyped; 壹伴 advertises「素材采集：支持一键无损采集文章、图片、样式到公众号素材库」and「导入HTML」. Add a fully local 导入文章 panel: the creator pastes article HTML copied from an editor/reader page or picks a saved .html file, and a dependency-free deterministic converter extracts the title, flattens WeChat's nested <section> wrappers, strips inline styles/classes/scripts/styles, decodes entities, and maps headings, paragraphs, lists, quotes, fenced code, links and images to clean markdown, previewing the result with counts and warnings before 新建草稿 creates a draft through the existing drafts:create funnel. Discovered <img> sources are listed as candidates — inline data: URIs can be saved into the EXP-006 素材库, http(s) URLs stay as links and are never fetched, and no other network call, push, schedule or publish is ever made; it lives in packages/core/src/import behind studio:article-import-preview/create IPC with design-token-only UI, so Draft-First and the no-scraping redline are preserved.

## EXP-037 — Add Focus Mode that dims all but the active sentence or paragraph
- Date: 2026-12-08T05:21:10+00:00
- Category: editorial-pkm
- Competitor: iA Writer (Focus Mode) (https://ia.net/writer)
- Commit: `9bd446c`
- Duration: 640s
- Tests: 0
- Summary: Long WeChat/XHS drafts are edited inside a busy Workshop crowded with AI and export panels, so writers lose their place; iA Writer's Focus Mode "highlights the sentence or paragraph you're working on and fades everything else." Add a fully local 专注模式 to the Workshop editor: a scroll-synced mirror layer renders the same markdown with only the sentence (or whole paragraph) under the caret at full contrast and token-derived dim styling everywhere else, recomputed on every caret/selection move, and suspended during CJK IME composition so Chinese input stays legible. It lives in a pure renderer domain (focus-mode.ts) plus EditorPanel/EditorToolbar and a small focus store; it only changes the editing view, with no LLM, network, schedule, push, or publish call.

## EXP-038 — Add local QR end-card composer with themed caption, avatar and library save
- Date: 2026-12-08T05:40:54+00:00
- Category: visual-automation
- Competitor: Canva (QR Code Generator) (https://www.canva.com/qr-code-generator/)
- Commit: `d635a53`
- Duration: 1181s
- Tests: 0
- Summary: Creators end every 公众号 article and XHS carousel with a 关注引导/scannable code, but MediaDesk can only store a pre-made QR image from elsewhere — it cannot generate a branded end card, so creators leave for Canva or 草料二维码. Add a fully local 关注卡片 composer in the Workshop: enter a URL or short text payload, choose a preset (公众号名片 1080×1080, XHS 3:4 1080×1440, story 9:16, compact 600×600), edit a CJK caption/handle/tagline and an optional avatar or brand logo from the EXP-006 素材库, and get a deterministic card whose QR matrix comes from the existing pure byte-mode encoder (extracted into a shared core module) with a guaranteed ≥4-module quiet zone, a contrast check on the chosen token colors, and logo placement outside the code. It renders through the existing offscreen card-capture pipeline behind studio:follow-card-render/save IPC, previews at exact pixel size, exports PNG, and saves into the 素材库 (content-hash dedupe) where 插入草稿 inserts an asset:// image link. Static codes only — no dynamic short links, scraping, or network calls — and nothing is pushed or published, so Draft-First is preserved.

## EXP-039 — QUARANTINED — Add an approval review gate with reviewer notes before Draft-First queueing
- Date: 2026-12-08T06:32:24+00:00
- Duration: 3087s
- Reason: final verdict=REJECT, verify rc=0
> creatorhub-desktop@0.1.104 build
> node scripts/build-desktop.mjs && electron-vite build

Built dist/packages cleanly (server, dsh-plugin, iPhone PWA).
vite v8.4.1 building ssr environment for production...
transforming...
✓ 277 modules transformed.
rendering chunks...
dist/electron-vite/main/index.mjs  910.56 kB

✓ built in 74ms
vite v8.4.1 building ssr environment for production...
transforming...
✓ 75 modules transformed.
rendering chunks...
dist/electron-vite/preload/index.cjs  10.09 kB

✓ built in 8ms
vite v8.4.1 building client environment for production...
transforming...
✓ 2442 modules transformed.
rendering chunks...
dist/electron-vite/renderer/index.html                     0.65 kB
dist/electron-vite/renderer/design-tokens.css              3.90 kB
dist/electron-vite/renderer/assets/index-BncxAUWd.css    118.18 kB
dist/electron-vite/renderer/assets/index-g1EPmQPj.js   2,561.11 kB

✓ built in 208ms
[7/8] Running Playwright Electron E2E smoke...
Muse 3D scene: webgl backend, non-blank 4.2%, orbit 2.20→0.01 on release
Muse workspace bridge: poke, pet, typing, ZIP export, alert expiry, agent think/abort, inactivity sleep
Muse cross-pane stage: one persistent figurine (hero/dock/corner spring morph, mood preserved), radial ring mood preview 4 s, pet/poke, Motion Studio expand, dock/minimize cycle, Craft Floor clean
Muse Motion Studio: 9/9 graph nodes, 36/36 edges, nine-state deck drives every mood, finish fingerprints 3138570773/3491539

## EXP-040 — Add one-click Chinese typography normalizer with rule-level diff preview
- Date: 2026-12-08T06:55:13+00:00
- Category: cn-creator
- Competitor: 135编辑器 (一键排版/智能排版), with 壹伴助手 排版优化/自动排版 as adjacent benchmark (https://www.135editor.com/)
- Commit: `7d7549e`
- Duration: 1366s
- Tests: 0
- Summary: Creators typing drafts across WeChat, Notes and the MediaDesk editor routinely leave 「AI写作」「2026年」unspaced, use half-width , : ; and "..." inside Chinese text, and have no way to apply 中文排版规范 without hand-editing sentence by sentence — while 135editor markets 一键排版/智能排版 (“智能秒速排版，极致高效”) and 壹伴 a 排版优化 (“一键调整页边距、字间距等格式”) that do this instantly. Add a fully local 排版规范 normalizer in packages/core/src/studio/typography.ts: deterministic, individually toggleable rules for CJK↔Latin/digit spacing (盘古之白), full-width punctuation adjacent to CJK (guarding decimals, version numbers, times, ranges and emails), ellipsis (……) and curly quote normalization, stray-space/blank-line cleanup, and identical-punctuation collapse — all idempotent, with a protected-span masker that leaves fenced/inline code, frontmatter, URLs, asset:// links, wiki-links [[…]], HTML tags and $math$ byte-identical. It surfaces as a 排版规范 panel in the Workshop editor showing per-rule counts and a hunks diff preview built from the existing diffParagraphs engine, where the creator applies or rejects individual changes; applying saves through the existing draft save funnel (snapshotted by EXP-015 history) and never pushes, schedules, or publishes, so Draft-First is preserved.

## EXP-041 — QUARANTINED — Add selection AI quick actions with a reusable local prompt-preset library
- Date: 2026-12-08T07:17:29+00:00
- Duration: 1332s
- Reason: EXP-041 has not flipped passes:true in .ai/features.json

## EXP-042 — Add local Brand Kit with logo palette extraction and one-click card theming
- Date: 2026-12-08T07:53:44+00:00
- Category: visual-automation
- Competitor: Canva (Brand Kit) (https://www.canva.com/pro/brand-kit/)
- Commit: `726baaf`
- Duration: 2172s
- Tests: 0
- Summary: Every visual MediaDesk generates (quote, code, chart, cover, follow and collage cards) uses the same built-in studio themes, so a creator's 公众号/XHS/X output never matches their own logo, palette or type identity and they leave for Canva, whose Brand Kit centralizes "logos, colors, fonts, imagery, templates, and guidelines" and applies them across designs. Add a fully local 品牌资料 kit manager: store up to five kits (name, logo picked from the EXP-006 素材库, five color roles, and a curated CJK font pair for titles/body) and extract a deterministic palette from the logo by clustering its RGBA pixels (median-cut/k-means with ΔE dedupe and transparent-pixel skip) using Electron nativeImage sampling handed to a pure core function. A contrast-aware mapper assigns the kit onto the existing STUDIO_TOKEN_NAMES TokenMap, auto-adjusting lightness to WCAG AA (>=4.5:1 body text, >=3:1 large title) and warning when a pick cannot be made readable. It lives in packages/core/src/studio/brand-kit.ts behind studio:brand-kit-* IPC with a Workshop 品牌资料 panel showing a live quote/code/chart/cover preview matrix; applying a kit only changes the content theme passed to the existing card renderers (UI chrome keeps design-tokens.css) and nothing is uploaded, pushed, scheduled or published, so Draft-First is preserved.

## EXP-043 — Add a local hashtag library with pillar sets, rotation, and draft tag audit
- Date: 2026-12-08T08:27:07+00:00
- Category: social-scheduling
- Competitor: Later (Saved Captions / pillar-based hashtag sets) (https://later.com/blog/instagram-hashtags/)
- Commit: `525d96e`
- Duration: 2000s
- Tests: 0
- Summary: Creators publishing to 小红书, X and 公众号 retype the same hashtag blocks, drift into duplicate or over-long tags, and have no reusable per-pillar library. Later's Saved Captions workflow recommends saving 10–15 hashtags per content pillar, pulling the most relevant handful into each post, and keeping separate libraries per account. Add a fully local 话题标签库 with named sets per platform/pillar (normalized #tags, CJK/Latin-aware dedupe, configurable count and length caps), least-recently-used rotation that suggests N tags not recently used, and a draft tag audit that counts tags and flags duplicates, width variants, over-long tags and platform-range mismatches with one-click insert/remove into the draft body. It lives in packages/core/src/studio/hashtag-sets.ts + hashtag-store.ts behind studio:hashtag-* IPC and a Workshop 话题标签 panel, only reads/writes local library JSON and draft markdown, and makes no network, push, schedule or publish call, so Draft-First is preserved.

## EXP-044 — Add local Chinese typo and confusable-word proofreading with click-to-fix
- Date: 2026-12-08T08:45:39+00:00
- Category: cn-creator
- Competitor: 壹伴助手 (Yiban) — 一键检测 (https://yiban.io/detection)
- Commit: `317b129`
- Duration: 1108s
- Tests: 0
- Summary: 公众号 creators routinely 群发 articles with 错别字 or 易混词 (在/再, 做/作, 帐/账, 登陆/登录, 竟然/竞然), because MediaDesk currently only offers 文风检查 (clichés/filler) and a compliance guardrail — neither catches proofreading errors. Borrow 壹伴's one-click 检测 entry point: add a deterministic, fully local 校对 engine (packages/core/src/studio/proofread.ts plus a curated rule table) that scans draft markdown with context-guarded confusion rules, reuses buildProtectedMask to skip fenced/inline code, URLs, asset:// images, wiki-links and HTML, and returns findings with exact source offsets, a suggestion and a rule id. It surfaces as a 校对 panel beside 文风检查 in the Workshop editor: click a finding to select its exact span, 应用 rewrites only that hunk (rejecting stale/overlapping offsets like the typography normalizer), 忽略 persists a per-draft whitelist, and a scan count badge re-runs on demand — no LLM, network, schedule, push or publish calls, so Draft-First is preserved.

## EXP-045 — Add a local drafts library with saved views, filters and bulk queueing
- Date: 2026-12-08T09:11:36+00:00
- Category: editorial-pkm
- Competitor: Obsidian (Bases core plugin) (https://obsidian.md/help/bases)
- Commit: `dc3ad8e`
- Duration: 1554s
- Tests: 0
- Summary: Creators accumulate dozens of drafts, but the Workshop only shows a flat title list with no properties, filtering, or bird's-eye status. Obsidian Bases turns notes into database-like views where "each row is a file, and each column is a property", supporting multiple views and filter/sort/group. Add a fully local 稿件总表 that derives each draft's properties (platform, schedule/push status, content category, CJK-aware word count, deadline, updated/pushed time) from existing stores, offers filter/sort/group controls plus persisted named views (built-ins 全部草稿 / 待排期 / 本周到期 / 已推送), opens a draft on row click, and lets bulk-selected rows 批量加入队列 through the existing EXP-001 next-open-slot queue. It lives in a new packages/core/src/library domain behind library:* IPC and a Workshop 稿件总表 panel; it only reads local draft/schedule/goal/category records and writes saved-view config or Draft-First scheduled items, never pushing, publishing, or calling the network.
