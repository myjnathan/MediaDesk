# B04 配音 · 缺口检查（#14）

- 日期：2026-12-20
- 工作树：`codex/l0-14-voice`，起点 `origin/main` = `0db0685`（PR #42 合入）
- 依据：`docs/prd/B04.md`、`docs/prd/rules.md`、Issue #14（`issue-14.md`）及当前源码

## 现状（可核验）

- `apps/desktop/src/main/narration.ts`：`parsePcmWave` 校验 RIFF/WAVE、单声道 16-bit 22050Hz、0.5s–30s 与非静音；`buildNarrationTrack` 生成均匀槽位音轨和逐段 `segments`；`narrate` 固定调用 `/usr/bin/say -v Tingting -r 205`，逐段合成后一次性返回 `{seconds, wave}`。
- `apps/desktop/src/main/story-delivery.ts`：`prepare("voice")` 调 `narrate(folder, lines)`，SRT 由私有 `subtitles(lines, seconds)` 按均匀槽位重算；已有 `中文配音` 目录只读复用，无法按新语速更新。
- `apps/desktop/src/renderer-react/story/Delivery.tsx`：只有「生成配音」按钮和草稿类型选择。
- 复现（本机 macOS，真实 `say`，三段稿）：`narrate` 返回键仅 `seconds,wave`，成功目录为空、无片段缓存；第二次改第二段后仍重跑全部 `say`（约 1.9s）；第三参数语速被忽略；空白段落报错正常。

## 对照验收样本的缺口

| 验收点 | 缺口 | 可逆处理 |
| --- | --- | --- |
| 两档语速 | `narrate` 固定 `-r 205`，无档位选择，UI 无语速控件 | 新增共享档位 `standard=205` / `slow=170`，逐段可选；UI 语速下拉 |
| 逐段时间轴与字幕一致、首尾无截断、段间无重叠 | `narrate` 丢弃 `segments`；SRT 另行按槽位重算，无越界/重叠校验；`prepare` 失败统一吞成通用提示 | 字幕由 `segments` 生成并校验起止、相邻不重叠、不越过音轨；错误带受影响段号 |
| 改第二段只重合成该段 | 无片段缓存/复用标识，无法计合成请求；改词或换语速重跑全篇 | 内容寻址片段缓存（声音+语速+文本摘要），返回 `reused`/`synthesized`；未改段字节复用、起点移动 |
| 离线、超时、字幕越界保留已有音轨并指出受影响片段 | 失败仅 `系统语音不可用。`，无段号；超时只靠 `spawn` 选项；超长/静音错误无段号；已有 `中文配音` 更新路径不存在；不静默无声的策略未被测试锁定 | `NarrationError` 区分 `offline`/`timeout`/`invalid`/`subtitle-bounds` 并携带段号；缓存只写成功片段，已有交付目录原子替换，失败保留原音轨；禁止未授权声音 |
| UI 入口：语速选择、逐段试听/重合成 | 三个入口均不存在 | `Voice` 面板：逐段语速下拉、试听（复用或合成单段并播放）、重合成（强制单段）；应用沿用「生成配音」并传语速 |
| 重开保留语速与音轨版本 | 交付目录无片段清单 | `中文配音/旁白.json` 记录声音、语速、逐段起止、片段摘要；重开恢复语速与状态 |

## 边界与未纳入

- 画布/镜头修改归 #15；不引入外部 TTS、配乐、克隆声音或真实平台写入。
- 仅使用系统内置已授权中文声音婷婷（`Tingting`）；未授权音色请求直接拒绝，不回退无声版。
- 真实 `say` 验证只在 macOS 运行；非 macOS 的确定性测试用注入合成器，真实用例以平台守卫跳过并明示。
