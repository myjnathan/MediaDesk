## 变更类型与窄切片（Narrow PR）
- Associated Spec: `.ai/specs/<YYYY-MM-DD-slug>/spec.md`
- Gate 0 PRD Outline Alignment: `.ai/specs/00-prd-outline.md`

## 验收证据（Prove It Works）
- [ ] `./scripts/verify.sh` 在最后一次修改后完整通过（退出码 `0`）
- [ ] UI/交互改动附带真实启动验证或截图证据（未仅靠字符串断言）
- [ ] 独立只读 Anti-Slop Review 已通过

## Anti-Slop 自查
- [ ] 仅做最小必要改动（Laziness Protocol），未顺手重构无关文件
- [ ] 无冗余解释性注释或掩盖错误的空壳 `try/catch`
- [ ] 无硬编码密钥、Cookie、Token 或明文日志泄露
