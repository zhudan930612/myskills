# 技能维护交接

只记录当前状态与仍生效的隐性约束；过程细节查 git 历史。

## 当前状态与待决项（2026-12-01）

- **现役规模**：15 个 `shared` 技能（含新增 `orca-cli`、`orca-computer-use`、`orchestration`）+ 2 个 `gemini-only` 技能（`deep-research`、`gemini-frontend-design`，位于 `~/.gemini/config/skills/`）。
- **目录与校验**：Gemini 已统一使用 `~/.gemini/config/skills`（真实目录 + 单技能 Junction，已清理 `~/.gemini/skills` 与 `~/.gemini/antigravity/skills`）；`global-skill-sync.ps1 -Strict` 与 `tools/skills-audit.ps1 -Strict` 均通过（0 阻断、0 警告）。
- **待决项**：
  - `~/.copilot/skills/agent-reach`（2026-10-29 由 Agent Reach setup 新建，不在 manifest 托管范围），待确认清理或保留。

## 踩坑记录、隐性约束与恢复指针

### 同步与登记
- **先预演再同步**：同步前先跑 `-DryRun` 核对计划动作。两套 `skills-sync.ps1` 已改用 `[System.IO.Directory]::Delete` 卸载 Junction 并拒绝同步指向 `~/.agents/skills` 的整目录 Junction，但手工在 PowerShell 5.1 操作时仍严禁对 Junction 执行 `Remove-Item -Recurse -Force`（会沿联接删空目标）。移除共享技能先删源与 manifest，再同步。
- **双套脚本放行名单同步**：客户端自管或专属目录必须在 `skills/global-skill-sync/scripts/` 与 `tools/` 两套 `skills-sync.ps1`、`skills-audit.ps1` 中同步放行（当前放行：Claude `synced`、Codex `.system` + `codex-only`、Gemini `gemini-only`）。
- **JSON 格式**：`skills-manifest.json` 保持 2 空格缩进（同步脚本自动补登记会用 `ConvertTo-Json` 重写格式，提交前核对 diff）；`.skill-lock.json` 为 `npx skills` 生成的 2 空格 JSON，勿用 `ConvertTo-Json` 覆盖。

### Agent Reach
- **安装**：用 `uv tool install https://github.com/Panniantong/Agent-Reach/releases/latest/download/agent-reach.zip`，再跑 `agent-reach setup`；可执行文件在 `~/.local/bin/agent-reach.exe`。PyPI 同名 `agent-reach` 不是本项目。
- **setup / update 会重写 `skills/agent-reach`**：会覆盖本地中文 `description`、删掉“专门平台技能优先”选路并改为 CRLF；运行前备份，运行后用 `git diff` 恢复定制并改回 LF。旧版 `references` 中有过时路由，以现役 `SKILL.md` 及 CLI 帮助为准。
- **安装器链接误报**：会把指向共享源的 Junction 报成 copy；迁移、卸载或重建链接前先核查真实 `Target`。
- **编码问题**：Git Bash 下用 Python 打印 Reach 的 JSON 输出会报 GBK 错误，需加 `PYTHONIOENCODING=utf-8`。

### 已移除技能的恢复点
- `9154be5`（2026-11-28）：共享技能精简前被移除的 56 个技能。
- `4e5e4a9`（2026-11-28）：移除的 `agent-collab` 完整内容。
