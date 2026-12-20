# Claude Code 开工指令

现在开始 MediaDesk 的 [#4](https://github.com/myjnathan/MediaDesk/issues/4) 子任务，仅处理单页配文超长时的局部返工。先遵守宿主 PAI 加载规则，读取 docs/factory/agents/MediaDesk-Agent.md 和同目录 README.md，执行其中的项目初始化与交付约定。确认当前工作树 MediaDesk-Claude，分支 codex/claude-4-caption。路径或分支不匹配就停，不要在其他工作树操作。汇报三行后直接开发。

只可写 apps/desktop/src/main/story-tools.ts、tests/story-creation.test.ts。若需拆分，可新增同层 story-caption-repair.ts 及对应测试。禁止改变渲染器、共享协议、搜索策略或其他 Agent 的代码。

1. 先读现有单页图层修复和模型调用上限。构造普通四页图文，只有第 2 页配文 24 个汉字，其他页合格。记录首次失败，确认是整组重写、局部修复失败，还是已有修复。若已满足则补验证后交接，不造重复功能。
2. 仅在能确认单页配文独有问题时，使用现有返工机会请求该页短句。保持现有 8 至 23 字校验。只接纳新配文，不接纳模型附带的其他字段。重新校验整组、来源与正文。禁止静默截断，不可增加模型请求上限。特殊月相路径保持原契约。
3. 验证 23 字正常、24 字只修第 2 页、返回无效文本、伪造字段、多页同时错误及停止操作。核对其余页、标题、图层和原引文不变。确认单页图层越界的既有修复仍有效。无效结果不能入库或覆盖旧版。
4. 运行 node --test tests/story-*.test.ts 和完整检查。交付首轮失败、修复后请求次数及字段差异。若获授权仅推自己的分支，Draft PR 写 Refs #4。独立验收、合并和安装由 Codex 负责。
