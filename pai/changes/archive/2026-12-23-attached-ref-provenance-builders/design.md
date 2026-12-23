# Design: Pure attached-reference builders

## Shape

- `buildFileAttachedRef(file: FileRead): AttachedRef` keeps prior inline behavior: `id=lib:${folder.id}/${relPath}`, label=file.name, text=`(excerpt || note || name).slice(0,1400)`, source=`授权文件夹《${folder.name}》 · ${relPath}`, folderIds=[folder.id].
- `buildTopicAttachedRef(topic: WikiTopic): AttachedRef` keeps prior inline text lines (`概览：...`, optional `要点：a；b`, optional `我的观点：...`) joined by LF and sliced 1400; source uses `usableCount(topic)` (citations not offline); folderIds is unique list of every citation's folderId in citation order including offline citations (they remain authorized but temporarily unavailable).
- Hooks only call builder + addAttachedRef. Existing F25 store/epoch logic consumes resulting refs and snapshots `folderIds`.

## Equivalence and limits

- Tests compare exact object output for normal file/topic, fallback from empty excerpt, truncation at 1400 for both builders, optional points/opinion omission, offline source count and duplicate folder IDs. They don't exercise React rendering; the hooks' only changed lines are pure builder invocation.
- Maliciously huge/cyclic topic objects, non-string fields from backend or runtime data races are outside typed IPC contract; no backend authorization semantics changed.
