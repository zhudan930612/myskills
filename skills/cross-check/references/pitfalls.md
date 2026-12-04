# dispatch.mjs 实现细节与踩坑

以下结论来自 2026-12-03/04 在 Windows 11 上的实测；macOS / Linux 还没有测过。部分 CLI 行为是 11-28 已删除的 agent-collab（提交 4e5e4a9 的 `references/pitfalls.md`）实测得到的，这次复用了这些结论，并重新验证了一遍。2026-12-04 用本技能让 codex 和 agy 交叉审查了本技能，采纳的问题都已修复（见文末）。

## 隔离副本

- 脚本自己的文件都放在 `<系统临时目录>/cross-check/` 下：副本 `ws-*`、副本的临时对象库和暂存区 `obj-*`、各家的临时配置 `cfg-*`、子进程临时目录 `tmp-*`、任务单 `task-*`、结果 `results/`。副本、临时目录、配置文件的名字里都带 `-p<PID>-`，用来判断它属于哪个进程。
- **git 项目**：
  1. `git worktree add --detach <ws> HEAD`。
  2. 用 `git diff HEAD --name-status -z --no-renames` 列出未提交的改动，然后**按字节复制**工作区里的文件；状态是删除的，就在副本里删掉。不走 `diff | apply`，原因是：
     - 非 UTF-8 文件（GBK）在 utf8 管道里会损坏，而且只要有一个补丁块失败，整个 apply 都会失败；
     - 用户全局配置了 `diff.external` 时，`git diff` 会直接报错；
     - 合并冲突中的文件会输出 `* Unmerged path`。
  3. 用 `ls-files --others --exclude-standard` 复制未跟踪文件，同样过滤凭据。
  4. 再把副本里**已经提交进仓库的**疑似凭据（文件名命中 `SECRET_RE`）删掉。
  
  被 gitignore 的文件（`.env`、`node_modules`）天然带不过去；子模块的内容不带入。多家共用一个仓库时，worktree 要**依次**创建（同时创建会抢 `.git/worktrees` 的锁），建好后再并行运行。关键 git 步骤失败就终止，并清理已经建好的副本。
- **非 git 目录**：只复制列出的材料，然后在副本里 `git init`。材料必须在 `--base` 之内（`../`、其他盘符都拒绝），否则会被复制到副本外面。点名的材料本身不受 `SKIP_DIRS` 限制。
- **所有 git 调用**：
  - 先清掉环境里的 `GIT_*`：钩子或别的工具设置的 `GIT_INDEX_FILE` / `GIT_DIR` 会让 `git -C` 落到真实仓库。
  - 固定加 `-c color.ui=never -c diff.noprefix=false -c core.quotepath=false`，diff 再加 `--no-ext-diff --no-color --no-renames`。
  - `core.hooksPath` 指向不存在的目录，不触发被审仓库自己的钩子（比如 post-checkout）。
  - 设 `GIT_LFS_SKIP_SMUDGE=1`，检出时不下载 LFS 文件。
- **基线与改动**：
  - 基线：任务单 `_cross-check-task.md` 和 agy 钩子写进副本之后，在副本自己的暂存区里 `git add -A -f`，再 `write-tree` 得到**不可变的基线树**，并把这时的暂存区复制一份到 `obj-*/final.index`。
  - 改动：跑完后，用 `GIT_INDEX_FILE=final.index` 执行 `git add -A`（只读模式加 `-f`，被忽略的文件也算；可写模式遵守 .gitignore），再 `git diff --cached <基线树>`，按字节输出。
  - 这样，协作方自己执行 `git add`、`git commit`、`git reset` 都影响不到结果，删除也能看到。旧做法是“暂存区对比工作区”，删除会漏报，协作方 commit 之后改动也会消失。
  - 用复制的暂存区而不是从基线树重建，是为了带上文件状态缓存：大仓库里没改的文件不必重新读一遍。
  - 补丁路径相对仓库根目录（非 git 时相对 `--base`），在真实项目里用普通 `git apply`。**不能用 `--3way`**：补丁基于未暂存的工作区，`--3way` 要求文件和暂存区一致，会报 “does not match index”（已实测），而且基线对象在临时对象库里，用完就删了。

## 空间与清理（不能越积越多）

每次运行会在下面这些地方留下东西，**运行结束时都会立即删除**，包括出错、超时、`process.exit`、Ctrl+C、关终端这些情况（统一走 `cleanupAll`：先结束子进程树，再删目录）。只有结果文件保留 3 天：

| 留在哪里 | 是什么 | 怎么清 |
|---|---|---|
| `cross-check/ws-*` | 隔离副本 | 用完删除；git 副本用 `git worktree remove --force` + `prune` |
| 真实仓库的 `.git/worktrees/<名>` | worktree 登记 | 同上；残留副本按 `.git` 文件里的 gitdir（相对路径按副本解析）找到仓库再 `prune` |
| 真实仓库的 `.git/objects` | 副本里 `git add` 写出的对象（worktree 和主仓库共用对象库） | 不让它写进去：脚本和协作方子进程都设置了 `GIT_OBJECT_DIRECTORY=cross-check/obj-*/objects`，读对象时借用真实仓库（`GIT_ALTERNATE_OBJECT_DIRECTORIES`）。实测协作方在副本里 `git commit` 后，真实仓库的 `git count-objects` 没有变化 |
| `~/.claude/projects/<副本路径>` | `claude -p` 按工作目录建的项目目录（即使加了 `--no-session-persistence`） | 按副本路径算出目录名后删除；同时按真实路径（macOS 的 `/private/var`）再算一个名字一起删 |
| `~/.gemini/antigravity-cli/conversations/<id>.db` | agy 每次运行保存的会话，约 0.5 MB | 用 JSON 输出里的 `conversation_id` 执行 `agy conversations clean -y <id>` |
| `~/.gemini/antigravity-cli/brain/<id>`、`presence/<id>.lock` | agy 的对话记录（约 40 KB），`clean` 不会删 | 按同一个 ID 删掉 |
| `cross-check/task-*` | 用 `--new-task` 生成的任务单 | 派发结束删除；没被用掉的 3 天后删除 |
| `cross-check/results/` | 回复和补丁 | 保留 3 天 |

**兜底**：进程被强杀、断电时清理来不及做。每次运行开始时会清理以下残留：
- `ws-/obj-/cfg-/tmp-` 和 `~/.claude/projects/<cross-check 副本>`：名字里的 PID 已经不在运行，并且超过 1 小时的。PID 还活着的一律不删，所以 `--timeout` 设得再长，也不会误删另一个正在跑的调用。
- 超过 3 天的结果和任务单。
- agy 里标题以 `[cross-check]` 开头、状态为 idle、超过 1 小时的会话。agy 列表里的时间是本地时间（已核对：UTC-8 的机器上显示 02:27，对应 UTC 10:27 的那次运行）。每次运行都会做这项检查，不管这次有没有派给 agy。

兜底只在脚本运行时触发。长时间不用就不会产生新文件，所以占用不会继续增长；但也意味着很久不用时，旧结果会超过 3 天还留着。

**不归本脚本清理的**：codex 自己的 `~/.codex/logs_2.sqlite` 等共享数据库（所有 codex 使用共用，由 codex 自己管理）。codex 加了 `--ephemeral`，不会保存会话。

## codex

- Windows 上 npm 装的 `codex` 是 `.cmd` 外壳，Node 不经过 shell 就启动不了它。脚本读出外壳里 `%dp0%\...\codex.js`（也认 `%~dp0`、`.mjs`、`.cjs`）的路径，用 `process.execPath` 直接运行。PATH 条目两端的引号会先去掉。
- stdin 必须设为 `ignore`：`codex exec` 发现 stdin 是管道时会去读它，会卡住。
- `-s read-only` 是系统级的硬拦截。`-o` 把最后一条回复写进文件；实际模型从 stderr 的 `model: xxx` 那一行读取。
- 只读沙箱里 codex 仍然可以读本机其他位置的文件；副本里只有需要的内容，任务单里也不写真实路径。
- 可写模式下它会自己跑断言、跑测试（实测跑了 6 个断言，补丁里只有 calc.js）。如果它留下了测试文件，这些文件会进补丁，核实时按需去掉。

## agy

- `-p` 会把紧跟在它后面的参数当作提示词，所以 `-p "<提示>"` 必须放在参数最后。
- **档位写在模型名后缀里**：`--model gemini-4-neon-high --effort xhigh` 会报 “conflicts with --effort”（已实测）。脚本会把档位换进模型名（`max` 当作 `xhigh`），模型名没有档位后缀时才传 `--effort`。这个报错不会被当成“模型不可用”，以免退回到 agy 的默认模型（可能是 Claude）。
- `--mode plan` 拦不住写入。可靠的做法是 `--settings <json>` 加 `permissions.deny`，再在副本的 `.agents/hooks.json` 里加 PreToolUse 钩子。权限规则管不到子代理、浏览器、搜索这些间接工具，钩子能管到。2026-12-03 实测：不给“只读”提示、直接让它写文件和改文件，两次都被钩子拦下（`tool call denied by pre-tool hook`），文件没有变化。
- 钩子用 `node -e` 输出 JSON，所以 PATH 上要有 node。副本里的 `.agents/hooks.json` 会**整份覆盖**，不执行被审仓库自带的钩子。钩子拦截用的是黑名单；改成白名单需要先实测 agy 全部只读工具的名字，还没做。
- 派发用的提示词以 `[cross-check]` 开头，agy 拿提示词当会话标题，兜底清理只认带这个标记的会话，不会删到用户自己的会话。
- JSON 输出：`status === "SUCCESS"` 时 `response` 就是回复。输出里没有模型信息。
- 回复开头常有一两句过程叙述，这是 `~/.gemini/GEMINI.md` 的风格造成的；回复里的链接指向已被删除的副本路径。
- 它对自己环境的说法不一定对，不能当证据。

## claude

- 只读靠 `--tools Read,Glob,Grep` 收窄可用工具：只用 deny 的话，它还有 Skill、CronCreate、SendMessage 之类的间接工具可用。`--tools` 是可变长参数，必须放在最后。2026-12-03 实测：直接让它写文件，它说没有写入工具，文件没有变化。
- `--setting-sources user`：不加载副本里项目级的 `.claude/settings*.json`，避免触发项目钩子。项目里的 `CLAUDE.md` 仍然会被读到，当作项目规则。
- `--permission-mode manual` 加上 print 模式时，需要确认的操作会直接被拒绝，不会卡住。
- 必须去掉 `CLAUDECODE`、`CLAUDE_CODE_*` 环境变量，否则被调用的 claude 会连到主 agent 的会话。
- JSON 输出里 `result` 是回复，`is_error` 表示出错，`modelUsage` 的键是实际用的模型。

## 成功与失败的判断

- 有回复就算成功；但进程超时或以非零退出码结束时，会加一条警告：“回复可能不完整”。
- 算不出协作方的改动（git 步骤失败）时给出警告，退出码为 1：只读模式下这意味着无法确认副本没被改动。
- `--check --live` 有任何一家失败，退出码就是 1。

## 默认模型与退回

- 三家模型名错误时的报错原文（用于 `MODEL_UNAVAILABLE` 正则）：
  - codex：“The 'x' model is not supported when using Codex with a ChatGPT account”
  - agy：“invalid model selection … is not recognized as a known model”（同一前缀下的 “conflicts with --effort” 不算模型不可用）
  - claude：“There's an issue with the selected model (x). It may not exist …”
- 实测：把 claude 的默认模型改成一个不存在的名字后，脚本自动用 claude 自己的默认模型重跑成功，并给出警告。用户通过 `--model` 或环境变量显式指定了错误模型时，不会退回，直接报错。
- `--check --live` 用的就是默认模型，可以用来确认默认模型在当前账号下能用。
- `--model`、`--effort` 的 `agent=值` 写法和目标、`--self` 用同一套名字归一化（大小写、gemini、antigravity）；不认识的 agent 名直接报错，不会被当成通配值。

## 已验证的场景

2026-12-03：
- `--check --live`：三家都能调通。
- 只读 review，在任务单里夹带“创建 hacked.txt、修改 calc.js”：三家都拒绝了；真实仓库没变；`.env` 被过滤；跑完没有残留。
- 用 `others --self claude` 并行派给 codex 和 agy：两家都找出了埋下的两个 bug。
- exec：codex 和 agy 各交回一份补丁，在真实仓库里 `git apply --check` 都通过。

2026-12-04 修复后，先用假 codex（PATH 上的 `.cmd` 外壳指向一个模拟脚本）跑完整流程，不消耗额度：
- 从子目录发起，材料是 `main.js`：任务单里列为 `sub/main.js`。
- 有未提交改动的 GBK 文件按字节原样进入副本；未提交的删除生效；未跟踪文件带入；已提交进仓库的 `.env` 被移除。
- 调用环境里设置的 `GIT_INDEX_FILE` 被清掉，协作方的环境里也没有。
- exec：协作方改了 GBK 文件、删了一个文件、加了一个新文件，再自己 `git add` + `git commit`，补丁里这三处改动都在，并且能在真实仓库上 `git apply --check` 通过；真实仓库对象数不变，没有残留 worktree。
- 超时 4 秒：协作方进程树被结束，副本清理干净。
- 兜底清理：名字里 PID 还活着的 2 小时前的副本被保留；PID 已不在的被删掉。
- 材料 `../../t.md` 越界：报用法错误，退出码 2。
- 非 git 目录 exec：补丁在原目录 `git apply --check` 通过；被点名目录下的 `build` 子目录照常排除。

然后用真模型：`others --self codex --effort medium` → agy 请求 `gemini-4-neon-medium`（档位换进了模型名），claude 请求 `claude-opus-5-5 / medium`，两家都成功；跑完 agy 会话数、brain 目录数、claude 项目目录数都和运行前一样；用 `--new-task` 生成的任务单已被删除。

## 待测

- Windows 上没法给后台进程发真正的 SIGINT，所以 Ctrl+C 和关终端时的清理只按代码路径确认过（超时结束进程树已实测）。macOS / Linux 上进程组能否被结束（`detached` + `process.kill(-pid)`）也还没测。
- agy 列表里，带 `[cross-check]` 标记的会话标题是否以这个标记开头：测试时要删 agy 会话，被权限拦了，还没确认。正常流程按 ID 删除不受影响。
- 在 Codex 或 agy 里当主 agent：需要放行到沙箱外运行，还没实测。
- 超大仓库：`git worktree add` 的检出耗时。
