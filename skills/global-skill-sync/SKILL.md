---
name: global-skill-sync
description: 执行跨客户端的全局技能同步并做一致性校验。触发词：同步技能、全局技能同步、global skill sync。用于新增、移除技能或修改技能登记、客户端链接后，同步到 Claude、Cursor、Gemini、Codex；已有 junction 正常时，仅修改共享源文件不需要重新同步。
---

# Global Skill Sync

将共享技能源 `~/.agents/skills` 的变更同步到所有客户端（含 pi），并输出标准化结果：目录解析结果、各目录数量、专属技能、审计摘要和最终结论。

## Trigger Phrases
- 同步技能
- 全局技能同步
- global skill sync

## Bundled Scripts
- `scripts/global-skill-sync.ps1`（默认入口）
- `scripts/skills-sync.ps1`
- `scripts/skills-audit.ps1`
- `scripts/path-resolution.ps1`

## Workflow
先判断变更类型：若仅修改共享源文件内容，且客户端 junction 仍正确指向该源，内容直接生效，无需运行同步。新增、移除技能、登记或链接变化，或用户明确要求重新同步时，再执行以下流程。
1. 在技能目录执行默认命令：
`powershell -ExecutionPolicy Bypass -File .\scripts\global-skill-sync.ps1`

2. 若需要严格模式：
`powershell -ExecutionPolicy Bypass -File .\scripts\global-skill-sync.ps1 -Strict`

3. 若执行环境不是目标用户上下文，可显式传参覆盖目录：
`powershell -ExecutionPolicy Bypass -File .\scripts\global-skill-sync.ps1 -HomeDir C:\Users\YourName`

4. 若需要先检查解析路径与计划动作，使用：
`powershell -ExecutionPolicy Bypass -File .\scripts\global-skill-sync.ps1 -DryRun`

## Path Resolution Rules
- 优先级：显式参数 > 环境变量 > 基于脚本位置反推 > 当前运行用户目录兜底
- 共享技能根目录默认从脚本所在位置反推，不依赖当前运行账号
- 支持的显式参数：
  - `-HomeDir`
  - `-AgentsRoot`
  - `-SharedPath`
  - `-ClaudePath`
  - `-CursorPath`
  - `-GeminiPath`
  - `-CodexPath`
  - `-PiPath`
- 支持的环境变量：
  - `SKILL_SYNC_HOME_DIR`
  - `AGENTS_HOME`
  - `SKILL_SHARED_ROOT`
  - `CLAUDE_SKILLS_DIR`
  - `CURSOR_SKILLS_DIR`
  - `GEMINI_SKILLS_DIR`
  - `CODEX_SKILLS_DIR`
  - `PI_SKILLS_DIR` / `SKILL_SYNC_PI_PATH`
- pi 目录默认 `~/.pi/agent/skills`（全部为指向共享源的 junction，无专属技能）

## Output Contract
- Resolved Paths（本次执行实际命中的目录）
- Sync Status（已同步客户端 / 未找到目录并跳过的客户端）
- Folder Counts（shared/claude/cursor/gemini/codex）
- Dedicated Skills（各客户端相对 shared 的专属技能）
- Audit Summary（blocking/warning/info/建议退出码）
- Conclusion（同步成功 / 存在问题）
- Client Skill Counts（各客户端技能数量与专属技能表格）

## 输出要求

执行脚本后，默认汇总实际源目录、同步状态、各客户端数量、审计结论及所有 blocking/warning 和处理建议。正常路径明细、重复表格和完整日志在用户要求或排障需要时提供；失败或跳过的客户端必须明确说明。

## Behavior Rules
- 默认执行“同步 + 审计 + 结果汇总”，不进行其他业务改动。
- `-DryRun` 仅做模拟同步并照常输出检查结果。
- 同步前先扫描 `~/.agents/skills`；若发现共享技能目录尚未登记到 `skills-manifest.json`，则自动补登记后再继续同步。
- 自动补登记的默认口径为：`scope=shared`、`source=local:managed`、`owner=local`、`status=active`；`-DryRun` 只输出计划动作，不落盘。
