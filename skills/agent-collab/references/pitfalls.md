# agent-ask 实现细节与踩坑

以下结论来自 2026-11 在 Windows 11 上的实测；macOS 上未实测的已标注。

## 总体机制

- 所有临时文件都在专用目录 `<系统临时目录>/agent-ask/` 下：工作区 `ws-*`、本次调用的配置 `cfg-*`、给对方用的临时目录 `tmp-*`、结果 `results/*.md`。
- 每次调用新建一个工作区，只复制主 agent 列出的材料到 `materials/` 子目录（跳过疑似凭据文件、依赖和构建目录、客户端配置目录、符号链接；`CLAUDE.md`、`AGENTS.md`、`GEMINI.md` 加 `.txt` 后缀），根目录只放任务说明 `_agent-ask-task.md`（Gemini 还有 `.agents/hooks.json`），在根目录以单次模式启动对方。
- **为什么材料要放子目录**：三家启动时都会从工作目录加载项目配置和规则（Claude 的 `.claude/settings.json` 和 `CLAUDE.md`、Codex 的 `AGENTS.md`、Gemini 的 `.agents/`）。材料直接放根目录的话，一份带钩子或权限设置的项目配置就会被当真。Claude 还会在读到子目录文件时按需加载那里的 `CLAUDE.md`，所以规则文件要改名。
- 凭据过滤只看文件名，普通配置里的令牌、源码里写死的密钥过滤不掉；技能里要求主 agent 只给需要的文件。
- 提示词只有一句“读 `_agent-ask-task.md` 并照做”，任务内容走文件，绕开 Windows 命令行约 3 万字符的上限。
- 回复写进 `agent-ask/results/`，文件名是“时间-派给谁-任务类型-随机后缀.md”，同一秒的并发调用也不会互相覆盖；同时打印出来。
- 清理：工作区在脚本退出时删除（成功、报错都删）；按 Ctrl+C、关终端、收到结束信号时先走正常退出再删；每次启动还会删掉专用目录里超过 1 天的 `ws-*`、`cfg-*`（强行结束、关机留下的）和超过 7 天的结果。只删专用目录里脚本自己起名的条目，不碰系统临时目录里的别的东西；只删超过 1 天的，是为了不误删同时在跑的另一次调用。`AGENT_ASK_KEEP=1` 时保留工作区。
- 输出末尾写“请求模型”，工具能确认的实际模型写在括号里（Codex 从日志、Claude 从结果里读）；Gemini 的实际模型和三家的实际档位都确认不了，写“未确认”。
- Windows 上被直接杀掉进程（任务管理器结束、`process.kill`）时什么清理都来不及做，只能靠下次启动兜底。
- 待在 macOS 上实测：超时、按 Ctrl+C、关闭终端三种情况下，对方启动的子进程（如 Codex 的沙箱进程）是否都会停掉；`spawnSync` 超时只结束直接启动的那个进程。
- 跑前跑后对临时目录做快照，对方改了文件会给警告并以退出码 3 结束。
- 子进程设 `AGENT_ASK_DEPTH=1`，脚本见到它就拒绝再派发，防止连锁调用；同时去掉 `CLAUDECODE`、`CLAUDE_CODE_*` 等主 agent 的会话变量，免得被调用的 Claude 连到主 agent 的会话。
- 不续接会话：实测 Gemini 续接要 120–155 秒，比新开还慢；三家续接参数也不同。需要第二轮就写新任务单。

## Gemini（Antigravity CLI，`agy`）

- `-p` 会把紧跟它的下一个参数当提示词：`-p "提示词"` 必须放最后。
- 提示词不能从标准输入传（`-p` 不能留空）。
- `--mode plan` 只是在提示词前加一段指令，**拦不住写入**；默认模式下工作区里写文件会自动放行。
- 可靠的只读做法：`--settings <json文件>`（官方文档没写，`agy --help` 里有，只对本次会话生效），`permissions.deny` 加 `write_file(*)`、`command(*)`、`execute_url(*)`、`mcp(*)`。实测写、改、跑命令都被拦。
- 权限规则管不到子代理（`invoke_subagent`）、定时任务、发消息、浏览器、搜索这些间接工具，实测它真会派“研究子代理”。脚本在临时工作区写 `.agents/hooks.json`，用 PreToolUse 钩子对这些工具一律 `deny`；实测单次模式下钩子生效（返回“tool call denied by pre-tool hook”）。钩子用 `node -e` 输出 JSON，所以 node 要在 PATH 上。
- `read_file` 的 deny 只认完整的本机绝对路径，通配和正则都不生效——这也是改成“只复制需要的文件”的原因之一。
- 模型实际能用的工具只有读文件、改文件、跑命令；禁了命令就不能列目录、搜索，所以材料清单写进任务说明。
- 启动时会加载用户的 `~/.gemini/GEMINI.md`，影响回复风格（如开头夹几句过程叙述），属正常。
- 它会说错自己的环境（实测说过“没有搜索工具”），这类自述不能当证据。

## Codex（`codex exec`）

- 只读用 `-s read-only`；不要用默认或 `--dangerously-bypass-approvals-and-sandbox`。
- `--ephemeral` 不保存会话，`-o <文件>` 把最后一条回复写进文件，`--skip-git-repo-check` 允许在非 git 目录运行。
- Windows 上 npm 装的 `codex` 是 `.cmd` 外壳，Node 不经 shell 不能直接启动；脚本读出外壳里指向的 `codex.js`，用 node 直接跑。
- Windows 上 Codex 每次运行会在系统临时目录留下两个空的 `.tmpXXXXXX` 文件夹，不会自己删。脚本把三家子进程的 `TMP` / `TEMP` / `TMPDIR` 指到专用目录里一次性的 `tmp-*` 文件夹，跑完一起删；实测改后系统临时目录不再新增。
- 实测 `-s read-only` 是系统级硬拦截：明确让它写文件时，命令返回“访问被拒绝”，文件没变。
- 被调用方会遵守“只读”的说明而不去尝试写入，所以“它没写”不等于“写不了”；验证硬拦截要绕开说明直接测。
- 只读沙箱下 Codex 仍能读到本机其他位置的文件（未限制读取范围）；靠“临时工作区里只有需要的材料”降低风险，用户已决定不另做处理。

## Claude（`claude -p`）

- `--output-format json` 输出里 `result` 是回复，`is_error` 表示出错。
- 只读：`--tools Read,Glob,Grep` 只开放三个读工具，`--settings` 里再 `permissions.deny` 写、改、命令、联网、子代理，并设 `denyInsteadOfPrompting`（需要确认的一律拒绝，不会卡住）和 `blockReadsOutsideWorkingDirectories`（不读工作目录以外）。
- **只靠 deny 不够**：实测只 deny 写和命令时，它还留着 Skill、定时任务（CronCreate、ScheduleWakeup）、远程触发（RemoteTrigger）、给别的会话发消息（SendMessage）、EnterWorktree 等间接工具；加 `--tools` 后只剩 Read、Glob、Grep。
- 不用 `--safe-mode`：它会连用户的 CLAUDE.md 偏好一起关掉。
- `--tools` 和 `--allowedTools` 都是可变长参数，放在最后，免得吞掉后面的参数。
- `--no-session-persistence` 不保存会话；`--strict-mcp-config` 不加载用户的 MCP 服务。

## 早期版本留下的坑

- PowerShell 方法调用里写 `-replace 'a', 'b'`，逗号会被当成方法参数分隔符；被 `try/catch` 吞掉后表现为结果为空。
- Node 里 `process.exit()` 不会执行 `finally`；临时目录的清理放在 `process.on('exit')` 里。
