# 游戏开发技能安装记录（2026-12-25）

小魅推荐、用户确认直接执行。三个技能均已安装并验证可被技能检索搜到。

## 来源核实

- 本地技能目录原无这三个（muse.skill_search 查无）。
- 公开来源定位：上游仓库 [gamedev-skills/awesome-gamedev-agent-skills](https://github.com/gamedev-skills/awesome-gamedev-agent-skills)，技能原名为 `router` / `game-ui-ux` / `game-feel`；另有 bgrenat/godot-game-dev-studio 将其改名 `gamedev-*` 导入（34 star、LGPL-3.0）。选择从上游原仓库取内容，本地目录与 frontmatter name 对齐为 `gamedev-router` / `gamedev-game-ui-ux` / `gamedev-game-feel`，正文未改。
- 上游数据（2026-12-25 GitHub API 实查）：17,877 star、1,944 fork、Apache-2.0 许可证、2026-06-24 建仓、2026-12-20 仍在推送；README 与技能名对应（82 技能、router 为入口）。免费、无需 API key。
- 取用提交：`2edd54a2af7234030770e862b155057df79988be`（2026-12-20）。

## 静态安全审计结论：通过

- 三个技能目录只有 Markdown 文件（SKILL.md + references/），无任何脚本、无可执行文件；未运行任何来历不明代码（下载时 raw 服务曾返回 503 错误页，已重试并按仓库文件树字节数核对一致）。
- 全文扫描无索要密钥/密码、无上传用户数据、无远程代码执行、无绕过审批类指令；命中的 "upload" 仅为路由表中 Steam/itch 发布技能的描述文字。
- 外链仅官方文档（Godot、Unity、Microsoft、W3C、gameaccessibilityguidelines）。
- 内容为纯指导型：引擎识别与技能路由、HUD/菜单布局与安全区、打击感（震屏/顿帧/缓动）。

## 装了什么

| 本地目录 | 上游路径 | 文件 |
|---|---|---|
| `~/workspace/custom-skills/gamedev-router/` | `router/` | SKILL.md、references/custom-engines.md、references/engine-detection.md、references/routing-table.md、LICENSE、SOURCE.md |
| `~/workspace/custom-skills/gamedev-game-ui-ux/` | `skills/disciplines/game-ui-ux/` | SKILL.md、references/layout-and-flow.md、LICENSE、SOURCE.md |
| `~/workspace/custom-skills/gamedev-game-feel/` | `skills/disciplines/game-feel/` | SKILL.md、references/feedback-recipes.md、LICENSE、SOURCE.md |

未装上游 `router/agents/openai.yaml`（其他智能体的配置，与本机无关）。每个目录附 Apache-2.0 LICENSE 与 SOURCE.md 来源说明。

## 验证

- 三个目录存在，SKILL.md 可读，frontmatter name/description 完整。
- muse.skill_search 以三个技能名检索均能搜到对应技能。
- 注意：router 的路由表指向同仓库其他 80 个技能（引擎/流派/工作流），本机未装；使用 router 时只能路由到本机已有技能（gamedev-game-ui-ux、gamedev-game-feel 及现有 UI 技能），缺的技能按需再装。
