# 烬醒 · Emberwake

一个单文件浏览器小游戏：HTML + Canvas 2D + 原生 JS，零依赖、无联网资源，浏览器打开就能玩。

## 怎么玩

用浏览器直接打开 `index.html`。

- **移动**：鼠标 / WASD / 方向键 / 触摸拖动
- **切换形态**：点击画面 / 空格 / 右下按钮 / 轻点画面
- **目标**：收集与你**同形态**的光点得分；碰到异形态会熄灭一格火光（共 3 格）
- 连击越高倍率越高；每 10 连击触发「唤醒」，清掉全场异色光点
- **暂停**：P / Esc；最高分保存在 localStorage
- **开始 / 重开**：Enter 或点按钮

## 文件

- `index.html` — 整个游戏（单文件）
- `.playtest/` — 自动化试玩脚本与报告（需要 `npm i playwright`）

## 制作方式

- 团队：DSH worker 制作，claude 与 codex 并行评审，lead 合并
- 技能：awesome-gamedev-agent-skills（router / game-loop 等）
