# 技能维护交接

## 2026-10-29：共享技能与 Agent Reach 1.6

- Agent Reach 1.5 → 1.6 使用 uv 安装及 setup；共享技能已重新加回本地中文描述和“专门平台技能优先”的选路。上游 setup/update 可能重写 SKILL.md，升级后应重新核对本地定制。
- 1.6 安装器把 Cursor/Gemini 上指向共享技能的 Windows junction 报告为 copy；实际链接仍指向共享源。执行其技能迁移、卸载或重建链接前，先检查 junction 的真实目标及其记录，避免误改共享源。
- 安装器保留了 1.5 的旧 references 文件；其中部分是旧 CLI 路由，不应当作 1.6 的使用说明。以新版 SKILL.md 实际引用的资料和当前 CLI 帮助为准。
- 旧版技能和登记快照保存在本次工作目录 work/skill-updates/backup；凭据配置若存在也在备份中，应按敏感信息处理。
