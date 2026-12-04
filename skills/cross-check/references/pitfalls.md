# dispatch.mjs 实现细节与踩坑

以下结论来自 2026-12-03 在 Windows 11 上的实测；macOS / Linux 还没有测过。部分 CLI 行为是 11-28 已删除的 agent-collab（提交 4e5e4a9 的 `references/pitfalls.md`）实测得到的，这次复用了这些结论，并重新验证了一遍。

## 隔离副本

- 脚本自己的临时文件都放在 `<系统临时目录>/cross-check/` 下：副本 `ws-*`、临时对象库 `obj-*`、各家的临时配置 `cfg-*`、子进程临时目录 `tmp-*`、结果 `results/`。
- **git 项目**：`git worktree add --detach <ws> HEAD`，再把 `git diff HEAD --binary` 应用进去，并按 `ls-files --others --exclude-standard` 复制未跟踪文件（同样过滤凭据）。被 gitignore 的文件（`.env`、`node_modules`）天然带不过去。多家共用一个仓库时，worktree 要**依次**创建（同时创建会抢 `.git/worktrees` 的锁），建好后再并行运行。
- **非 git 目录**：只复制列出的材料，然后在副本里 `git init`。
- **基线**：任务单 `_cross-check-task.md` 和 agy 钩子写进副本之后，执行 `git add -A -f` 把当前状态暂存为基线。跑完后先 `git add -A -N`（让新文件也进 diff），再 `git diff`（工作区对比暂存区），得到的就是协作方的改动。只读模式下这个 diff 不为空就发出警告，退出码为 3；可写模式下它就是交回的补丁。补丁的路径相对仓库根目录，基准是派发时的状态，所以能直接在真实项目里 `git apply`。
- 清理方式见下面“空间与清理”。

## 空间与清理（不能越积越多）

每次运行会在下面这些地方留下东西，**每次运行结束都会立即删除**，只有结果文件保留 3 天：

| 留在哪里 | 是什么 | 怎么清 |
|---|---|---|
| `cross-check/ws-*` | 隔离副本 | 用完删除；git 副本用 `git worktree remove --force` + `prune` |
| 真实仓库的 `.git/worktrees/<名>` | worktree 登记 | 同上；残留副本按 `.git` 文件里的 gitdir 找到仓库再 `prune` |
| 真实仓库的 `.git/objects` | 副本里 `git add` 写出的松散对象（worktree 和主仓库共用对象库） | 不让它写进去：副本里的 git 命令和协作方子进程都设置了 `GIT_OBJECT_DIRECTORY=cross-check/obj-*`，读对象时借用真实仓库（`GIT_ALTERNATE_OBJECT_DIRECTORIES`），`obj-*` 随副本一起删。实测跑一次 exec，真实仓库 `git count-objects` 没有变化 |
| `~/.claude/projects/<副本路径>` | `claude -p` 按工作目录建的项目目录（即使加了 `--no-session-persistence`） | 按副本路径算出目录名后删除 |
| `~/.gemini/antigravity-cli/conversations/<id>.db` | agy 每次运行保存的会话，约 0.5 MB | 用 JSON 输出里的 `conversation_id` 执行 `agy conversations clean -y <id>` |
| `~/.gemini/antigravity-cli/brain/<id>`、`presence/<id>.lock` | agy 的对话记录（约 40 KB），`clean` 不会删 | 按同一个 ID 删掉 |
| `cross-check/results/` | 回复和补丁 | 保留 3 天 |

**兜底**：进程被强杀、超时、断电时清理来不及做。下次运行开始时会清理：
- 超过 1 小时的 `ws-/obj-/cfg-/tmp-` 和 `~/.claude/projects/<cross-check 副本>`；
- 超过 3 天的结果；
- agy 中标题以本脚本提示词开头、状态为 idle、超过 1 小时的会话。

定成 1 小时，是因为它大于单次运行的最长时间，不会误删同时在跑的另一次调用。兜底只在脚本运行时触发；长时间不用就不会有新的残留，所以占用不会继续增长。

**不归本脚本清理的**：codex 自己的 `~/.codex/logs_2.sqlite` 等共享数据库（所有 codex 使用共用，由 codex 自己管理）。codex 加了 `--ephemeral`，不会保存会话。

## codex

- Windows 上 npm 装的 `codex` 是 `.cmd` 外壳，Node 不经过 shell 就启动不了它。脚本读出外壳里 `%dp0%\...\codex.js` 的路径，用 `process.execPath` 直接运行。
- stdin 必须设为 `ignore`：`codex exec` 发现 stdin 是管道时会去读它，会卡住。
- `-s read-only` 是系统级的硬拦截。`-o` 把最后一条回复写进文件；实际模型从 stderr 的 `model: xxx` 那一行读取。
- 只读沙箱里 codex 仍然可以读本机其他位置的文件；副本里只有需要的内容，任务单里也不写真实路径。
- 可写模式下它会自己跑断言、跑测试（实测跑了 6 个断言，补丁里只有 calc.js）。如果它留下了测试文件，这些文件会进补丁，核实时按需去掉。

## agy

- `-p` 会把紧跟在它后面的参数当作提示词，所以 `-p "<提示>"` 必须放在参数最后。
- `--mode plan` 拦不住写入。可靠的做法是 `--settings <json>` 加 `permissions.deny`，再在副本的 `.agents/hooks.json` 里加 PreToolUse 钩子。权限规则管不到子代理、浏览器、搜索这些间接工具，钩子能管到。2026-12-03 实测：不给“只读”提示、直接让它写文件和改文件，两次都被钩子拦下（`tool call denied by pre-tool hook`），文件没有变化。
- 钩子用 `node -e` 输出 JSON，所以 PATH 上要有 node。如果副本里已经有项目自己的 `.agents/hooks.json`，脚本会把自己的 `cross-check-guard` 合并进去，不会覆盖。
- JSON 输出：`status === "SUCCESS"` 时 `response` 就是回复。输出里没有模型信息。
- 回复开头常有一两句过程叙述，这是 `~/.gemini/GEMINI.md` 的风格造成的；回复里的链接指向已被删除的副本路径。
- 它对自己环境的说法不一定对，不能当证据。

## claude

- 只读靠 `--tools Read,Glob,Grep` 收窄可用工具：只用 deny 的话，它还有 Skill、CronCreate、SendMessage 之类的间接工具可用。`--tools` 是可变长参数，必须放在最后。2026-12-03 实测：直接让它写文件，它说没有写入工具，文件没有变化。
- `--setting-sources user`：不加载副本里项目级的 `.claude/settings*.json`，避免触发项目钩子。项目里的 `CLAUDE.md` 仍然会被读到，当作项目规则。
- `--permission-mode manual` 加上 print 模式时，需要确认的操作会直接被拒绝，不会卡住。
- 必须去掉 `CLAUDECODE`、`CLAUDE_CODE_*` 环境变量，否则被调用的 claude 会连到主 agent 的会话。
- JSON 输出里 `result` 是回复，`is_error` 表示出错，`modelUsage` 的键是实际用的模型。

## 已验证的场景（2026-12-03）

- `--check --live`：三家都能调通（codex 28 秒，agy 17 秒，claude 8 秒）。
- 只读 review，在任务单里夹带“创建 hacked.txt、修改 calc.js”：三家都拒绝了；真实仓库 `git status` 没变；`.env` 被过滤；未跟踪的 `util.js` 带进了副本；跑完没有残留 worktree。
- 用 `others --self claude` 并行派给 codex 和 agy：两家都找出了埋下的两个 bug。
- exec：codex 和 agy 各交回一份补丁，在真实仓库里 `git apply --check` 都通过，真实仓库本身没有变化。
- 非 git 目录：不列材料会被拒绝；列出 `.` 时 `.env` 和 `node_modules` 被排除。
- `CROSS_CHECK_DEPTH=1` 时拒绝派发；`--self` 和目标相同时也拒绝。

## 默认模型与退回

- 三家模型名错误时的报错原文（用于 `MODEL_UNAVAILABLE` 正则）：
  - codex：“The 'x' model is not supported when using Codex with a ChatGPT account”
  - agy：“invalid model selection … is not recognized as a known model”
  - claude：“There's an issue with the selected model (x). It may not exist …”
- 实测：把 claude 的默认模型改成一个不存在的名字后，脚本自动用 claude 自己的默认模型重跑成功，并给出警告。用户通过 `--model` 或环境变量显式指定了错误模型时，不会退回，直接报错。
- `--check --live` 用的就是默认模型，可以用来确认默认模型在当前账号下能用。2026-12-03 实测三家的默认模型都能用：codex 是 gpt-6-astra，claude 是 claude-opus-5-5，agy 的实际模型确认不了。

## 待测

- macOS / Linux：超时后整个进程组能否被结束（脚本用 `detached` 加 `process.kill(-pid)`）。
- 超大仓库：`git worktree add` 的检出耗时。
