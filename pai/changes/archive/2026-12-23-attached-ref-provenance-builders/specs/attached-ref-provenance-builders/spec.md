# attached-ref-provenance-builders Specification

## Purpose

Make production attachment provenance deterministic and directly testable, so revocation safety metadata is not supplied only by test fixtures.

## ADDED Requirements

### Requirement: 文件引用通过纯构造器生成出处

`buildFileAttachedRef(file)` SHALL return `id=lib:<folder.id>/<relPath>`, `folderIds=[folder.id]`, label=name, source=`授权文件夹《folder.name》 · relPath`, and text from excerpt, else note, else name, truncated to 1400 characters. `useLibrary.citeFile` SHALL use this builder rather than duplicate construction.

#### Scenario: 文件摘要回退与截断

- **WHEN** a file has excerpt `原文摘要`, an empty excerpt with note `用户手记`, or an empty excerpt with a note longer than 1400 characters
- **THEN** builder text is respectively excerpt, note, or the first 1400 characters; folderIds/source/id remain attached to the source folder

### Requirement: Wiki 引用记录全部依据文件夹与可用计数

`buildTopicAttachedRef(topic)` SHALL join present overview/points/manualOpinion lines as before and truncate to 1400 characters, count source display using non-offline citations, and set `folderIds` to unique citation folderIds in first-seen order including offline citations. `useLibrary.citeTopic` SHALL use this builder.

#### Scenario: 去重文件夹与离线依据

- **WHEN** citations reference folder-a twice and folder-b once, or include offline folder-c and active folder-a with empty opinion
- **THEN** folderIds are `[folder-a,folder-b]` and `[folder-c,folder-a]` respectively; source reports 3 and 1 usable citations; omitted points/opinion lines are absent; long overview text is cut to 1400
