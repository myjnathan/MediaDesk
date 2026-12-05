# Tasks: 会员同步额度计费与开放 API Key 接入

- Spec: `./spec.md`

- [x] Task 1: 建立 8 平台适配器契约与本地加密凭证仓 (`platforms.ts`, `credential-vault.ts`)
- [x] Task 2: 实现幂等额度预占/回滚账本 (`quota-ledger.ts`) 与单元测试
- [x] Task 3: 实现 `127.0.0.1` 本地开放 API 网关与 API Key SHA-256 鉴权 (`local-api.ts`)
- [x] Task 4: 实现轻量云端 License 签名与校验服务 (`apps/license-server/src/server.ts`)
- [ ] Task 5: 后续通过 `pai-wt new electron-ui` 与 `pai-wt new adapter-xhs` 分别推进桌面 UI 与首个真实平台适配器
