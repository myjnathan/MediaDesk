# MediaDesk Preview · local studio

English | [中文](muse-studio.zh.md)

This fork packages the studio as a macOS arm64 Electron application. The [earlier workspace plan](m2-workspace.md) and [creation scenarios](m3-creation.md) document the design inputs. The application uses the native layout and plugin system. The HTML study and screenshots are separate design evidence.

## Open a work

Open MediaDesk Preview. The isolated profile starts in the studio without a provider key. Try the landscape example, start a draft, edit one page, then save a version. Select another destination to open its existing variant or prepare a separate draft. Searching, pinning and archiving works leaves versions and reminders intact.

Local writing, checks and editing are available before choosing a model. Model conversations, remote extensions and scheduled model runs require their own setup, permissions and potentially paid services. Selecting a template or inserting a prompt only prepares a draft. A local agenda entry reminds the author in the foreground. A real automation has its own lifecycle in the schedule manager.

## Edit copies

Export from Sources before attaching media to a saved version. The application keeps opaque export identifiers under `Studio/Exports` in the preview user profile. Display names are separate. Removing a reference leaves the file intact. The media editor holds pending adjustments in memory. Export and save before exiting.

- Text and Markdown support local editing and composition. Word, PowerPoint and Excel editing covers supported text parts. A changed run may lose mixed formatting. Numeric and formula cells remain read-only. PDF editing works at page level.
- Images export to PNG. The video editor assembles cuts from one file, adjusts speed and framing, extracts cover frames and exports subtitles or a rendered MP4. Video export needs local FFmpeg and ffprobe. The preview checks standard Homebrew paths. The source limit is 128 MiB and ten minutes.
- The [desktop Host](../../apps/desktop/README.md) mediates local files. Office and PDF export rely on the bundled runtime. Edited copies and retained versions are local data, not a cross-device backup.

## Hand off carefully

The [Computer Use bridge](../../packages/computer-use/cua/README.md) checks a generated copy and its exact visible window before transport actions. Opening the working copy, verifying the window, sending a prompt and granting system and application permissions are separate actions. A free-form editing instruction is a request to the model. It does not impose a new operating-system permission boundary. Stop on unexpected focus, target or response. The author retains final control over saving and publishing.

Review the current version, inspect the selected attachments and check the destination account. Xiaohongshu, X and Douyin can attempt a limited handoff. WeChat Official Accounts, Channels, Kuaishou and Bilibili use manual handoff. Login, website changes, an occupied editor and attachment limits can all require manual work. A handoff receipt does not confirm publication.

## Reproduce the preview

Use the repository toolchain, a macOS arm64 build machine and the desktop packaging prerequisites. From the repository root run `MEDIADESK_LOCAL=1 pnpm run package:desktop:mac:arm64:unsigned -- --dir`. This produces an ad hoc local build without Apple notarization or a release feed. Do not install it over another application. Run `node apps/web/tests/mediadesk-preview.smoke.mjs` against that build to exercise isolated profiles and generated fixtures. The journey uses Homebrew tools from `/opt/homebrew/bin`.

The earlier M1 record covers the upstream runtime baseline. The studio tests cover the local interactions separately. Offline platform fixtures and a simulated player behind the built bridge provide no evidence of live account posting or compatibility with a particular professional editor.
