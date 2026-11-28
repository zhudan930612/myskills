# 技能维护交接

## 2026-11-28 · 新增 agent-collab（多 agent 协作）

- 新增共享技能 `skills/agent-collab`：用户明确要求交叉验证、审查、验收或独立起草时，主 agent 用 `scripts/agent-ask.mjs` 把任务只读地派给 Gemini（agy）、Codex 或 Claude，收回意见后核实、合并成一份。脚本用 Node 写，Windows / macOS 通用；使用者需要 Node 18+，以及至少一家的命令行工具已安装、已登录。
- Windows 上实测通过：三家都调通；写入被硬拦截；凭据类文件不复制；材料里的客户端配置和 CLAUDE.md / AGENTS.md 不会被对方加载；真实项目文件不变；临时文件集中在 `<系统临时目录>/agent-ask/`，并自动清理。macOS 尚未实测。细节和坑见技能的 `references/pitfalls.md`。
- 坑：`~/.claude/skills/` 里现在有个 `synced` 目录，是 Claude Code 存放从 claude.ai 同步下来的技能的地方，属于真实目录，不是 junction。`skills-sync.ps1` 会把客户端里不在清单上的条目当多余条目，用 `Remove-Item -Recurse -Force` 删掉，跑同步会连它的内容一起删。已修：`skills/global-skill-sync/scripts/` 和 `tools/` 下的 `skills-sync.ps1`、`skills-audit.ps1` 四个脚本都把 Claude 的放行列表改为 `@('synced')`；改后预演里没有删除动作，正式同步加严格审计结果是 0 blocking、0 warning，`synced` 完好。以后 Claude Code 如果再往 `~/.claude/skills/` 里加自己的目录，同样要先加进放行列表，再跑同步。
- 这次的改动还没有 git 提交。

## 2026-11-28 · 共享技能精简到 12 个

- 按用户指定只保留 grill-me、commit-work、neat-freak、author-agents-md、design-taste-frontend、impeccable、baoyu-design、global-skill-sync、skills-governance-audit、find-skills、herdr、agent-reach；其余 56 个共享技能目录、manifest 和 .skill-lock 条目都已删除。删除前的版本在 Git 提交 9154be5，可从这里恢复。
- manifest 里登记为 codex-only 的 dingtalk-mcp、preflight-check、publish-project 实际目录早已不存在，严格审计会报 3 条警告，本轮一并删除登记。已废弃的 full-output-enforcement 登记也已删除。
- 五个客户端同步完成，严格审计 0 blocking/0 warning；shared 和 Claude/Cursor/Gemini/pi 各 12 个，Codex 13 个（多一个 .system）。
- 坑：同步脚本用 Windows PowerShell 5.1 的 `Remove-Item -Recurse -Force` 删除客户端多余条目。5.1 下这样删除一个目标仍存在的 junction，可能连目标里的内容一起删掉。所以要先删共享源，或者先确认客户端条目都是目标已不存在的 junction，再运行同步。
- 坑：.skill-lock.json 是 2 空格缩进的 JSON（npx skills 生成）。用 PowerShell ConvertTo-Json 重写会改动整个文件的格式；要保留原格式，应改用 indent=2 写回。manifest 本身就是 PowerShell 5.1 格式，用 PS 5.1 写回即可。

## 2026-11-19 · 钉钉 MCP

- dingtalk-mcp 安装在 Codex 用户级技能目录，manifest 登记为 codex-only，让后续技能维护识别这项专属安装。Codex App Server 已发现并启用它。
- 检查钉钉 OAuth 接入时，普通浏览器打开 MCP 端点返回 401 是预期行为。用已授权的客户端读取工具列表来验证可用能力。静态抓取钉钉 MCP 市场时仅看到页面外壳，核对服务详情时使用可交互页面。
- 市场的服务详情可能在新标签打开。已实测钉钉日历详情页的「工具」标签能列出实际工具。Codex 的 OAuth 登记状态只用于诊断，实际能力以已授权连接返回的工具清单为准。

## 2026-11-10：微信表情制作与上架拆分

- 新增共享wechat-sticker-create，现有wechat-sticker-publish收敛为上架。规范归档/基线、检查脚本、技术校验器与交付约定共用原publish目录；两技能配套安装，旧脚本路径兼容。预览帧职责分本地选择与平台落实，项目现役引用已同步。
- 五客户端全部同步，严格审计0 blocking/0 warning。shared69，Claude/Cursor/Gemini/pi各69，Codex72（.system和两项原专属）；只新增create登记，原登记保持不变。
- 两技能结构校验、原验证器12用例、项目结构及迁移完整性检查通过；44个规范/脚本原文件未变。未制作素材、未操作后台、未刷新/接受规范基线，保留其他未提交修改，未做Git提交。

## 2026-11-09：微信表情自动投稿技能

- 新增共享技能 `skills/wechat-sticker-publish`，将已实测的内置浏览器动态专辑上传流程整理为素材校验、填表、提交和状态核验。静态专辑/单品按同类页面适配，特效明确需单独核实，不宣称已实测。
- 包含 Pillow 只读素材校验器与manifest、规格、浏览器参考；不绑定杏耳猫、Dawn、固定浏览器ID或用户文件路径，不把历史授权写成未来投稿许可。
- 同步前核对五客户端已有junction，无额外条目；自动补登记一项，严格审计0 blocking/0 warning。共享68项；Codex71项（含.system及两项专属）；Claude/Cursor/Gemini/pi各68项，均同步成功。
- 保留既有未提交改动，未执行Git提交。只修改/新增本技能及所需登记、交接。

## 2026-11-05：Creem 官方技能安装

- `creem` 0.1.0 的原版 SKILL.md、配套 HEARTBEAT.md 从 https://creem.io/ 下载到共享源 `skills/creem`；来源及逐文件 SHA-256 已登记到 `.skill-lock.json`，manifest 使用 `lock:creem`。官网直接提供 Markdown，不适用 GitHub 仓库安装器。
- 已同步 Codex、Cursor、Gemini、pi 并通过严格审计（0 blocking / 0 warning）。Claude 的 `C:\Users\zhudan\.claude\skills` 不存在，本轮跳过；初始化该客户端后再运行同步。
- 同步脚本可能移除非登记目录，运行前先用 `skills-sync.ps1 -DryRun` 核对。本轮计划仅新增四个 creem junction。配套 HEARTBEAT.md 只是参考文件，安装不代表启用定时监控、CLI 登录或付款操作。

## 2026-10-29：共享技能与 Agent Reach 1.6

- Agent Reach 1.5 → 1.6 使用 uv 安装及 setup；共享技能已重新加回本地中文描述和“专门平台技能优先”的选路。上游 setup/update 可能重写 SKILL.md，升级后应重新核对本地定制。
- 1.6 安装器把 Cursor/Gemini 上指向共享技能的 Windows junction 报告为 copy；实际链接仍指向共享源。执行其技能迁移、卸载或重建链接前，先检查 junction 的真实目标及其记录，避免误改共享源。
- 安装器保留了 1.5 的旧 references 文件；其中部分是旧 CLI 路由，不应当作 1.6 的使用说明。以新版 SKILL.md 实际引用的资料和当前 CLI 帮助为准。
- 旧版技能和登记快照保存在本次工作目录 work/skill-updates/backup；凭据配置若存在也在备份中，应按敏感信息处理。
