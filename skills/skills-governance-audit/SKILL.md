---
name: skills-governance-audit
description: "审计技能登记、客户端链接、触发边界与使用证据，输出治理问题和删减建议。"
---

# Skills Governance Audit

默认审计并提出建议；用户明确要求整理或修复时可按授权实施。按独特价值、触发质量和维护状态判断保留，不把低频或日志缺失当成无用。

## Command
`powershell -ExecutionPolicy Bypass -File .\scripts\skills-governance-audit.ps1 -Format markdown`

## Optional Params
- `-Strict`：将 warning 也视为失败（建议退出码=1）
- `-Format json`：输出结构化 JSON
- `-MinUsageToKeep <N>`：低于 N 次使用视为低频（默认 2）

## Output Contract
- Summary
- Client Skill Counts（各客户端技能数量与专属技能）
- Usage Log Sources（各客户端可用日志来源）
- Skill Usage Counts（每个技能使用命中次数）
- Suggested Removals（建议移除/低频候选）
- Findings
- Severity
- Suggested Fixes
- 建议退出码（0/1）

## 输出要求

执行脚本后，默认汇总审计结论、检查范围、客户端数量、使用统计的证据局限和可操作的问题。所有 blocking、warning 及其修复建议均须说明，不用逐行粘贴无异常日志。用户要求完整输出或排障确有需要时，再提供完整日志；不得把日志不可用当作技能未使用。
