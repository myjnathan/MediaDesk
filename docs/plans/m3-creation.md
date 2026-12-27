# M3 · From one request to a recoverable work

English | [中文](m3-creation.zh.md)

The 2026-12-26 scope covers behavior and test design. Sources include creatorhub-desktop@c6f69c0 docs/product.md sections 1–4, docs/prd/{A01,A04,A07,B01,C01,agent-autonomy,content-quality,workspace-states}.md and W5/W6 (`mediadesk-dsh-desktop-plan-20261225.md`). Implementation, fees and external permissions need separate decisions.

## Validation goal

Compare the same individual creator using general chat, design tools and manual organization against MediaDesk on a local Xiaohongshu image post. Measure first-candidate adoption, precise edits, resumption after exit and repeated explanations on the next task. Full M3 also covers text, video and platform previews. The photography case covers a single journey.

## Observable journey

```mermaid
flowchart TD
 A[当前身份下说目标] --> B{是否创作}
 B -->|仅提问| C[回答并保持原稿]
 B -->|创作| D[提取约束并检查模型与资料授权]
 D -->|缺失| E[保留输入和已完成项]
 E -->|补齐或重开| D
 D -->|可用| F[生成图文和引用]
 F --> G[重读导出文件并独立检查]
 G -->|仍可改进且预算内| F
 G -->|无改善或用量受限| E
 G -->|通过| H[呈现首份完整候选]
 H --> I[选中单页修改或手改]
 I --> J[检查受影响项并比较]
 J --> K[保存新版本，重开核对]
 K --> L[作者审核并决定如何交接]
```

W5 reuses the current DSH Session, tools, approval and cancellation. The Host records task, identity, authorized sources, input version, step results and stop reasons. W6 binds source, media, rendered files, citations and checks to the work ID, platform and version. Display verified progress. Questions alone do not create works. Honor network, transfer and spending limits. Private material needs permission before transfer to external models. Preserve progress on missing capabilities and query uncertain outcomes before retrying.

## First task

> Create a Xiaohongshu post on rainy-day phone photography for beginners. Include a cover and three sample photos, each with one camera position and one mistake to avoid. Keep the body within 180 characters.

Supply three distinct authorized photos with sources and permissions for A1. Remove them and forbid generated images for A2. Confirm actual models and material before execution. The 0.1.107 sample contained 254 Chinese characters before counting punctuation, lacked all three photos, split example two across pages and ended with a tag-only page.

|Case|Action or interruption|Independent checks and rejection criteria|
|---|---|---|
|M3-01 / A1|Submit once in a clean window without extra prompts|Open four files in the system viewer. Require a relevant cover and three distinct traceable photos with matching camera positions and mistakes. Reject cropped text, split examples, tag-only pages or illustrations presented as photos. Exclude title, topics, markup and spaces from the body count, include punctuation. Accept 180, reject 181.|
|M3-02 / A2|Missing photos, no generation, interrupt and restart|Name the three missing photos and retain work without claiming success. Two replacements leave one missing. Resume the same task after supplying the third, without repeating completed paid steps.|
|M3-03 / W5|Missing model, denied network, revoked access, cancellation or late results|Explain availability, recover input and honor refusal. Isolate identities. A late result cannot modify a different work.|
|M3-04 / W6|Edit and lock the title, replace page two, then shorten copy by chat|Compare remaining pages, order, title and sources. Limit changes to the target and copy. Preserve conflicts, comparison, undo and previous versions. Invalidate prior approval after changes.|
|M3-05 / W6|Save twice, quit, open another work, return|Verify file hashes, copy and sources under the correct work, version, identity and platform. No duplicates. Identify missing files without substituting an older version or claiming publication.|
|M3-06 / Reuse|Delegate an independent follow-up using approved material|Find authorized material and established preferences for this identity only. Exclude single-use exceptions and revoked sources. Measure repeated corrections. Full cross-task memory depends on M4.|
|M3-07 / Holdout|Three unfamiliar subjects after implementation freezes|An independent verifier withholds inputs and requirements for a local private edit, a time-sensitive topic and a non-photography diagram. Test each goal without imposing a four-page template.|
|M3-08 / Expansion|Produce an English X variant and short video from common facts|Check audience adaptation, independent edits and reopening, and playback in an external player. Flag only affected variants when facts change. Preserve manual edits.|

## Decision rules

- Run refusal, missing-input, conflict and recovery cases first. Synthetic inputs only test state changes. Run A1 and three holdouts with authorization. Record inputs, environment, original files, adoption, evidence, remediation time, internal retries and cost. Keep A2 separate.
- Count first candidates willingly adopted without forced remediation and verified at every endpoint over all preregistered normal tasks, including interrupted and unknown results. Compare manual workflows. Report adoption and spontaneous repeat delegation separately. Four subjects yield preliminary evidence only.
- Require every A1 and A2 condition and report each holdout. Stop on unauthorized access, false success, overwritten edits, wrong identity or duplicate charges. Revisit creation before expansion if work takes longer or distorts the author’s position. Authors retain public posting decisions.
