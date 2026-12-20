# Agy 开工指令

现在开始 MediaDesk 的 [#7](https://github.com/myjnathan/MediaDesk/issues/7) 子任务，仅改善手机宽度下的中文图文排版。先遵守宿主 PAI 加载规则，读取 docs/factory/agents/MediaDesk-Agent.md 和同目录 README.md，执行其中的项目初始化与交付约定。确认当前工作树 MediaDesk-Agy，分支 codex/agy-7-layout。路径或分支不匹配就停，不要在其他工作树操作。汇报三行后直接开发。

只可写 scripts/factory/render-lesson.mjs 和 tests/factory-lesson.test.ts。不得改模型提示、素材、正文、图层、应用 UI、共享类型或另一位 Agent 的代码。

1. 先用真实渲染器生成四页，原尺寸和 360 像素宽分别查看。重点找长句、引号、日期、连续数字和中英文混排的断行问题。试用“雨停后，背对太阳看向远处的水滴。”和自选边界句。保留确实出现问题的截图或原图，写失败测试。不能复现就报告，不为改而改。
2. 仅在有证据时优化分行。中文闭合标点不单独落在行首，左引号不悬在行末，尽量保留数字与单位，避免孤字行。优先语义停顿，确保计入标点后整句仍完整。不能靠缩小到难读、截字或改写文案过关。
3. 保留 1080 × 1440、原画面区域、色彩和层级、转义、无外部资源、渲染确定性与可访问描述。不要新增题材专用模板。核对原图及 360 像素预览，覆盖短句、23 字长句和含引号的句子。
4. 运行 node --test tests/factory-lesson.test.ts tests/almanac.test.ts 和完整检查。交付可打开的前后对照、回归结果和未验项。若获授权仅推自己的分支，Draft PR 写 Refs #7。独立验收、合并和安装由 Codex 负责。
