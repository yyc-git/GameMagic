# templates/ 已迁移

游戏脚手架模板已迁到资产库：

- `asset-lib/template/game-scaffold/asset.json`
- `asset-lib/template/game-scaffold/files/`

`scripts/build-templates.ts` 现在读写 `asset-lib/template/game-scaffold/files/`。
本目录仅保留说明，避免旧路径被误当作事实源。
