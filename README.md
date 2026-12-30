# Alca · 海雀

**Think with you. Create for you.**

Alca 是面向个人创作者的自媒体智能体。小雀是你的数字分身。你决定想让谁发生什么变化，小雀结合你的专业判断、受众需求和平台能力，选择表达形式，制作作品，并从获准读取的反馈中改进下一次创作。

**平台连接人与人，Alca 帮作者把内容做对。** 推荐、关注、评论、私信和社区关系留在原平台。Alca 不建社交网络，不做成员匹配、社区治理或个人信誉评分。

## 从一次摄影委托理解产品

“让刚学摄影的人拍湖面时，知道该给小船哪一侧留白。”想边拍边查，可以做小红书对比图文。想跟着示范学，可以做抖音短片。想亲手试，可以为抖音小站设计可拖动的取景练习。想向英语读者解释取舍，可以写 X 短帖。先选最能帮助观众的一种，其他形式按需要补充。

[打开摄影示例与路线](pai/roadmap/index.html) · [产品北极星](pai/roadmap/README.md) · [AI 开工指引](.Agent.md) · [工程现状](PROJECT_STATE.md)

## 三项交互要求

- **一个社媒入口**。在同一处选择账号、修改作品、准备发布和查看反馈。复用有效登录，日常无需手开后台、搬运文件或重新输入密码。
- **小雀动手用专业软件**。通过接口或 Computer Use 操作剪映、Photoshop 等工具，保留原稿，带回可编辑工程和预览。以实际回读结果判断完成。
- **边建议边执行**。作者随时可接手、改口、撤销。授权范围内的可逆步骤连续进行，只在平台要求本人登录验证和最终发布时交接。

上述是目标体验。M19 仅验证本机成品。跨软件交付、平台接入和实际采用分别取证。下一步用同一组摄影素材，比较观众看完示例后能否在另一张照片上独立选择构图并说明理由。

[桌面开发与打包](apps/desktop/README.md) · [M19 工作包](pai/changes/studio-m19/tasks.md) · [上游架构](docs/architecture.md)

本项目基于 DeepSeek Harness Desktop。下文保留上游框架说明与许可信息。

---

# DeepSeek Harness

English | [中文](README.zh.md)

DeepSeek Harness (`dsh`) is an open-source agent harness developed by [DeepSeek AI](https://deepseek.com).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## Developer preview

DeepSeek Harness is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**

Review the [safety notice](SAFETY.md) before running the project.

## Run

### Run from `npm`

Install `Node.js`, then run:

```sh
npx @deepseek-ai/dsh web
```

The command starts the Web UI at `http://127.0.0.1:3080` by default and opens it in the default browser for a local launch. An SSH launch only prints the host URL because the SSH client or editor owns the local forwarded address. Pass `--no-open` to run the server without opening a browser. See [Web UI guide](docs/user/guide/index.md).

### Run from source

To run from a repository checkout:

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts. `pnpm dsh web` uses those built artifacts without rebuilding.

## Community and support

- Submit feedback or bug reports through [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).
- Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.
- Join <a href="https://discord.gg/4MrtZUhpxg">DeepSeek Harness Discord community</a>.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Start with the [development guide](docs/development.md) and [architecture documentation](docs/architecture.md).

`pnpm run dev:web` builds, serves, and rebuilds client bundles on source edits in one terminal, and `make help` lists the matching Make targets for Web and Desktop; the guide's application commands section owns the full table.

For agents, follow [AGENTS.md](AGENTS.md).

## Citation

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
