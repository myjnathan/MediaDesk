# Design: Electron library revoke assertion

- In the existing default-account return flow after account isolation check, reopen the derived Wiki “雨雾题材”. Click `引用依据`; `setArea("home")` moves UI to creator area where `ConversationPane` shows `.md-ref-chip` containing “雨雾题材”.
- Wait for that visible chip, then call `openSources()` again because cite action left Sources. Navigate `来源与授权`, revoke the `素材库` authorization as before.
- After `已撤销文件夹授权` toast, assert the captured `derivedChip` is detached and `.md-ref-chip` count is 0 before continuing existing assertions (excluded citation, note/opinion retention, original files unchanged, empty search). No manual chip click.
- Old implementation filtering only `lib:<folderId>/` would leave `wiki:...` chip and time out/fail; current `buildTopicAttachedRef` stores citation folder IDs and store removes derived refs.
- Scope: isolated Electron + local fixture files + local server-free library smoke; not a pending confirm retry or real account revocation receipt.
