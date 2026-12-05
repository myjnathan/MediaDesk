# Spec: 会员同步额度计费与开放 API Key 接入

- Date: 2026-12-05
- Status: baseline-implemented (core billing/API skeleton verified; UI & live platform adapters pending next specs)

## 1. Goal & Non-Goals
- **Goal**:
  1. 在同步多平台账号数据与生成 AI 日报前，按用户订阅套餐（Free / Pro）执行额度预占、提交与失败回滚。
  2. 提供仅绑定 `127.0.0.1` 的本地开放 HTTP API（Bearer API Key SHA-256 鉴权），支持查询 8 平台指标及触发每日简报。
  3. 提供轻量云端 License 签发与签名校验接口（`apps/license-server`）。
- **Non-Goals (Out of Scope)**:
  - 本阶段暂未接入真实微信/支付宝订单回调与前端渲染窗口；
  - 各平台（抖音、小红书、微信公众号、视频号、人人都是产品经理、少数派、优设、X）真实抓取适配器通过后续独立 Spec 逐个实现。

## 2. Interfaces, State & Data Boundaries
- 支持平台注册表：`douyin`, `xiaohongshu`, `wechat-mp`, `wechat-channels`, `woshipm`, `sspai`, `uisdc`, `x`。
- 凭证仓 `LocalCredentialVault` 使用 AES-256-GCM 加密，摘要只返回前 4 位加 `****`。
- 开放端点：
  - `GET /v1/accounts/metrics?platforms=...`
  - `POST /v1/briefings/daily`（Free 套餐返回 `403 PRO_PLAN_REQUIRED`，额度不足返回 `402 QUOTA_EXCEEDED`，上游失败自动回滚额度并返回 `502`）

## 3. Verifiable Acceptance Cases
1. 未携带或已吊销 API Key 访问开放 API 返回 `401`。
2. 剩余 1 次额度时并发发起 2 个简报请求，仅 1 次返回 `200`，另 1 次返回 `402`。
3. 简报生成失败返回 `502` 且已预占额度自动退回。
4. HMAC License 签名校验能识别篡改与过期，且本地凭证仓可加解密并脱敏展示前缀。
