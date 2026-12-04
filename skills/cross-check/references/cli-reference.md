# 三家协作方：调用方式、模型、登录

以下内容是 2026-12 在 Windows 11 上实测的结果（codex-cli 0.172、agy 1.5.22、Claude Code 2.1.333）。版本升级后如果参数有变，以各家的 `--help` 为准。

## 怎么调用（脚本已经处理好，这里只做说明）

| | 只读（review / draft / verify） | 可写（exec） |
|---|---|---|
| **codex** | `codex exec -s read-only --ephemeral --skip-git-repo-check -C <副本> -o <回复文件> <提示>` | `-s workspace-write`，可以在副本里跑命令和测试 |
| **agy** | `agy --settings <json> --print-timeout Ns --output-format json -p <提示>`，settings 里 deny `write_file/command/execute_url/mcp`，另在副本的 `.agents/hooks.json` 里用 PreToolUse 钩子拦写入和间接工具 | settings 里不再 deny 写入，加 `--mode accept-edits`；命令、联网、子代理照样拦 |
| **claude** | `claude -p <提示> --output-format json --no-session-persistence --strict-mcp-config --setting-sources user --settings <json> --permission-mode manual --tools Read,Glob,Grep` | `--tools Read,Glob,Grep,Edit,Write --permission-mode acceptEdits`；Bash 等仍然 deny |

所有子进程都会设 `CROSS_CHECK_DEPTH=1`（防连锁派发），把 `TMP/TEMP/TMPDIR` 指向专用目录，去掉 `CLAUDECODE`、`CLAUDE_CODE_*` 和所有 `GIT_*` 环境变量，再把 `GIT_OBJECT_DIRECTORY` 指向临时对象库（git 副本时）。提示词以 `[cross-check]` 开头。

## 模型

**默认值**（用户 2026-12-03 选定，所有模式通用，写在 `dispatch.mjs` 顶部的 `DEFAULTS` 里）：

| 派给 | 默认模型 | 默认档位 |
|---|---|---|
| codex | `gpt-6-astra` | high |
| agy | `gemini-4-neon-high` | 写在模型名里 |
| claude | `claude-opus-5-5` | high |

优先级：`--model` / `--effort` 高于环境变量 `CROSS_CHECK_<CODEX|AGY|CLAUDE>_MODEL` / `_EFFORT`，环境变量高于默认值。多家时分别指定，写成 `--model codex=... --model agy=...`。默认模型不可用时，脚本会改用该工具自己的默认模型重跑一次并给出警告；用户显式指定的模型不会自动退回。

- **codex**：可用模型见 `~/.codex/models_cache.json`，目前有 `gpt-6.2-sol`、`gpt-6.2-astra`、`gpt-6.1-terra`、`gpt-6.1-sol`、`gpt-6-astra`、`gpt-6-sol`、`gpt-6-luna`、`gpt-5.6-luna`。档位可选 low / medium / high / xhigh / max，脚本用 `-c model_reasoning_effort=...` 传进去。实际模型从 stderr 读取。
- **agy**：用 `agy models` 查看。目前有 `gemini-4-neon-*`、`gemini-4-carbon-*`、`gemini-4-hydrogen-*`、`gemini-pro-orchestrator*`，**也有 `claude-opus-5-5-*`、`claude-sonnet-5-5-*`**。所以默认固定用 Gemini 模型，保证交叉验证时是另一家的模型。档位是模型名的后缀，不能和 `--effort` 同时用（会报 conflicts），脚本会把 `--effort` 换进模型名（`max` 当作 `xhigh`）。脚本确认不了 agy 实际用的模型，会写“未确认”。
- **claude**：可以用别名 `opus` / `sonnet` / `fable`，也可以写完整 ID。档位可选 low / medium / high / xhigh / max。实际模型从 JSON 输出的 `modelUsage` 读取。

## 安装和登录

| | 安装 | 登录 / 检查 |
|---|---|---|
| codex | `npm i -g @openai/codex` | `codex login`；`codex login status` |
| agy | Antigravity CLI 安装器（`agy install` 配置 PATH） | 在终端运行 `agy` 后登录；能 `agy models` 就说明已登录 |
| claude | Claude Code 安装器 | 在终端运行 `claude` 后登录；`claude auth status` |

`dispatch --check` 会检查以上各项；加 `--live` 还会让每家回一句话，确认真能调通。
