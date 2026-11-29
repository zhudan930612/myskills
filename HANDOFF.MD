# 技能维护交接

只记录仍然生效的坑和恢复点；每次改动的过程细节看 git 历史。

## 同步与登记

- **先预演再同步**：同步脚本会用 `Remove-Item -Recurse -Force` 删除客户端里不在清单上的条目。Windows PowerShell 5.1 下，删除一个目标仍存在的 junction 可能连目标内容一起删掉。所以正式同步前先跑 `-DryRun`，核对计划动作。移除技能时先删共享源和 manifest 登记，让客户端 junction 指向不存在的目标，再跑同步。
- **客户端自管目录要先放行**：`~/.claude/skills/synced` 是 Claude Code 存放从 claude.ai 同步来的技能的真实目录。`skills/global-skill-sync/scripts/` 和 `tools/` 两份 `skills-sync.ps1`、`skills-audit.ps1` 已把它加进 Claude 的放行名单（Codex 放行 `.system` 和 codex-only）。以后客户端再往技能目录里加自己的目录，先加进这四个脚本的放行名单，再同步。
- **JSON 格式**：`skills-manifest.json` 现为 2 空格缩进，手工编辑时保持原格式；同步脚本自动补登记时，会用 PowerShell `ConvertTo-Json` 重写整个文件的格式，提交前看 diff。`.skill-lock.json` 是 npx skills 生成的 2 空格 JSON，不要用 `ConvertTo-Json` 重写。

## Agent Reach

- **安装**：用 `uv tool install https://github.com/Panniantong/Agent-Reach/releases/latest/download/agent-reach.zip`，再跑 `agent-reach setup`；可执行文件在 `~/.local/bin/agent-reach.exe`。PyPI 上同名的 `agent-reach` 不是这个项目。
- **setup / update 会重写共享源 `skills/agent-reach`**：会把本地中文 description 换成上游长描述，删掉“专门平台技能优先”的选路，并把文件改成 CRLF。所以运行前先备份，运行后用 `git diff` 核对，恢复本地定制并改回 LF。旧版本留下的 references 里有过时的 CLI 路由，以当前 SKILL.md 引用的资料和 CLI 帮助为准。
- **安装器对链接的说法不能直接信**：它会把指向共享源的 junction 报成 copy。迁移、卸载或重建链接前，先查 junction 的真实目标。
- **编码问题**：在 Git Bash 里用 Python 打印 Reach 的 JSON 输出会报 GBK 编码错误，要加 `PYTHONIOENCODING=utf-8`。

## 已移除技能的恢复点

- 2026-11-28 共享技能精简到 12 个：删掉的 56 个技能，在提交 `9154be5` 里可恢复。
- 2026-11-28 移除 `agent-collab`（多 agent 协作）：完整内容在提交 `4e5e4a9` 里可恢复。

## 待处理

- `~/.copilot/skills/agent-reach`：Agent Reach setup 新建的上游原版真实目录副本，不在 manifest 管理的客户端里，还没处理。
