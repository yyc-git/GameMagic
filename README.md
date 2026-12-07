# GameMagic

自动开发游戏的平台：只输入提示词，查看/运行游戏与工具，封装内部细节；共享数据并自我进化。

- 设计文档：`笔记/项目文档/changes/`
- 技术栈：monorepo（yarn workspace）+ TypeScript + tsrs + ReScript（纯函数/算法）+ 每包 BDD/E2E
- 架构：小核心（kernel）+ 全模组（game-modules / platform-modules）

## 目录

- `packages/` — kernel / daemon / ui / shared
- `game-modules/` — 游戏能力模组（用户游戏用）
- `platform-modules/` — 平台能力模组（流程/门禁/工具/面板/管线）
- `templates/` — 项目脚手架模板
- `笔记/` — 平台自己的 issue / changes / specs / 代码笔记
