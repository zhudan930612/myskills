# ~/.agents — 全局 Agent 技能仓库

集中管理所有 AI 客户端（Claude / Cursor / Gemini / Codex / pi）共用的技能（skills），统一来源、统一版本、可审计、可回滚。本仓库是各客户端技能目录的**唯一事实来源（source of truth）**。

## 目录结构

```
~/.agents/
├── skills/                 # 技能本体（每个子目录一个技能，含 SKILL.md）
├── skills-manifest.json    # 技能清单：名称、作用域、来源、状态
├── .skill-lock.json        # 共享技能锁定信息（来源 URL / 哈希 / 安装时间）
├── tools/                  # PowerShell 管理脚本（详见 [tools/README.md](tools/README.md)）
│   ├── README.md           # 脚本使用说明
│   ├── skills-sync.ps1     # 将 skills/ 同步到各客户端（junction）
│   ├── skills-add.ps1      # 添加新技能
│   ├── skills-audit.ps1    # 审计技能目录一致性
│   └── path-resolution.ps1 # 路径解析公共模块（被其他脚本引用）
└── README.md
```

## 技能清单（12 个）

以 `skills-manifest.json` 为准；下表用途摘自各技能 SKILL.md 的 description。

| 技能 | 用途 |
| --- | --- |
| `grill-me` | 用户要求拷打或压力测试方案时，追问假设、依据与依赖，并记录确认结论 |
| `author-agents-md` | 生成、审查或精简 AGENTS.md |
| `design-taste-frontend` | 设计、构建、改版或审查网站与应用界面 |
| `impeccable` | 审查或改进现有前端的视觉层级、交互、响应式与可访问性 |
| `baoyu-design` | 以自包含 HTML 制作或修改视觉设计产物（UI 稿、原型、落地页、仪表盘、幻灯片等）及设计系统 |
| `commit-work` | 暂存改动、拆分提交或创建 Git 提交及提交说明 |
| `agent-reach` | 检索互联网或读取支持平台的内容；管理 Agent Reach 的安装、渠道和状态 |
| `find-skills` | 寻找或安装能完成特定任务的技能 |
| `global-skill-sync` | 新增、移除技能或调整登记、链接后，同步共享技能并校验一致性（触发词：同步技能） |
| `skills-governance-audit` | 审计技能登记、客户端链接、触发边界与使用证据 |
| `neat-freak` | 开发收尾或知识交接时，核对文档、规则与实际实现，整理残留 |
| `herdr` | 用户明确要求时操作 Herdr 的窗格、标签和代理（需要 HERDR_ENV=1） |

已移除的技能可从 git 历史恢复，恢复点见 [HANDOFF.MD](HANDOFF.MD)。

## 技能来源

现行登记以 `skills-manifest.json` 为准；`.skill-lock.json` 保留安装时的上游来源与哈希，不代表当前文件与上游逐字节一致。本地技能已按任务需要定制，更新上游时应比较并保留本地约束。

共享源内容修改会经现有 junction 生效；新增、删除、登记或链接变化才运行 `skills/global-skill-sync/scripts/global-skill-sync.ps1`。

## 常用操作

```powershell
# 同步技能到 Claude / Cursor / Gemini / Codex（pi 由 global-skill-sync 技能负责）
powershell -File tools/skills-sync.ps1

# 预览同步（不实际写入）
powershell -File tools/skills-sync.ps1 -DryRun

# 添加新技能（本地目录或 GitHub 仓库）
powershell -File tools/skills-add.ps1

# 审计技能目录一致性
powershell -File tools/skills-audit.ps1
```

也可以直接对 pi 说「同步技能」触发 `global-skill-sync` 技能代跑。

## 维护约定

1. **改技能 = 改 `skills/<name>/SKILL.md`**；内容修改经 junction 立即生效，不必同步。
2. 新增 / 移除技能后，同步更新 `skills-manifest.json` 与 `.skill-lock.json`，先 `-DryRun` 预演再同步。客户端里由客户端自己管理的目录（Claude 的 `synced`、Codex 的 `.system`）在同步脚本的放行名单里，不会被删。
3. 每次改动用 git 提交，提交信息遵循 Conventional Commits（如 `feat(skills): ...`、`fix(skills-xxx): ...`）。
4. 移除技能前先确认没有客户端正在使用（pi 侧使用记录：`~/.pi/agent/skill-usage.jsonl`）。
