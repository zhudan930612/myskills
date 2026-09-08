---
name: "merge-branch-to-main"
description: "把功能分支合并到 main 的完整流程（管理员验收制协作模型）：管理员可走本地合并直接 push（不走 PR，enforce_admins=false 已允许），或走 PR + code owner 批准；协作者必须走 PR。触发：合并分支、合分支、合并到主分支、把 XX 合到 main、merge to main、提 PR、合并后删除分支。"
version: 2
created: "2026-08-21"
updated: "2026-08-22"
---
## When to Use
触发词分流：说「**合并分支 / 合并到 main / merge to main / 把 XX 合到 main / 合分支**」→ 直接合并不走 PR（路径 A，管理员快捷合并）；说「**提 PR / 走 PR / 提合并请求**」→ 走 PR 流程（路径 B）。当前分支是 main 时先确认要合并哪个分支/哪个 PR。适用于 main 受保护（必须 PR + code owner review）或管理员可 bypass 的仓库；非受保护仓库可直接本地 merge + push（跳过 PR 步骤）。

## Procedure
1. 前置检查：读取 git status --short 并判断未提交改动是否与合并目标重叠。无重叠时可用隔离 worktree 安全完成；若合并会接触或覆盖未提交改动，先用隔离 worktree 避免影响；仍无法安全隔离时才停下说明。未经授权不 stash、提交、删除或覆盖用户改动。确认当前分支与角色（管理员 / 协作者 write）；git fetch origin 获取远程最新
2. 同步基线：git checkout main + git pull --ff-only；若本地 main 有未推送提交，先向用户说明（避免把未验收的本地提交随合并推出去）
3. **路径 A：管理员快捷合并（直接合并不走 PR）**——触发词「合并分支/合并到 main/merge to main/把 XX 合到 main」；仅当仓库 enforce_admins=false（管理员可 bypass）且用户确认：git merge <分支> --no-ff（保留功能分支历史；要线性历史用 --ff-only）→ 冲突处理（步骤 5）→ 验证（步骤 6）→ git push origin main 直接推送（受保护 main 对非管理员仍拒绝）
4. **路径 B：标准 PR 流程（走 PR）**——触发词「提 PR/走 PR/提合并请求」；协作者自己提 PR（推荐，管理员 Review→Approve→Merge 走 code owner review）；或管理员帮提（PR 作者=管理员不能自批，合并走 admin bypass）。**合并命令 `gh pr merge <PR号> --delete-branch` 会同时自动删除远端分支和本地工作分支**（远端删除也由仓库 `delete_branch_on_merge=true` 兜底）——删除后**无需再询问用户是否要删本地功能分支**，此操作已完成。**注意坑**：它不会删除 `.git` 里的 remote-tracking 引用（`origin/xxx`），需 `git fetch --prune` 清掉；远端被删后残留的 `origin/xxx` 引用是陈旧引用，不是真实分支。
5. 冲突处理（本地 merge 或 PR 分支需 rebase 时）：add/add——两边各自新增同名文件，比较 git show 两边版本保留更新/更完整的一版；content——两拨功能不重叠则手工合并共存，重叠按语义取舍；疑难冲突停下向用户展示让用户决定；解决后 git add 标记
6. 验证：运行仓库真实存在且与改动相关的检查（测试、构建、lint、文档链接/索引检查按实际情况选择），涉及 server/数据脚本时运行对应命令；PR 合并前确认 CI/安全检查通过
7. 收尾-本地分支：若走 PR 且用了 `--delete-branch`，本地工作分支已被自动删除，确认 `git branch` 无该分支即可。若未自动删（如手动本地 merge 或改为保留），按用户授权和仓库规则处理；在隔离 worktree 路线中只在隔离 worktree 验证和收尾，不 checkout 或改动原用户工作区。
8. 收尾-验证同步：git status -sb 无 ahead/behind；git ls-remote origin <分支> 无结果（远程已删）

## Pitfalls
- 直接 git push origin main 对**非管理员**会被拒（GH006 受保护分支）——协作者必须走 PR；管理员 direct push 仅当 enforce_admins=false
- 管理员直接 push 合并绕过了 review 记录（无 PR/approval 留痕）——需要留痕时走 PR；PR 合并后的远程分支删除已由 GitHub 自动处理（delete_branch_on_merge=true）
- PR 作者不能批准自己的 PR（GitHub 硬规则）：管理员帮协作者提的 PR 无法走正式 approve，合并用 admin bypass
- 远程分支删除后本地继续提交再 push → 远程分支会基于旧基线重建（git 默认重建不存在的远程分支）；继续开发前先 git merge main 同步基线
- 合并前不检查工作区干净 → 未提交改动混进合并；不 fetch/不 pull --ff-only → 基于过期 main
- 冲突无脑选 ours/theirs → 丢失另一分支功能；两拨不重叠功能通常需共存（如两套菜单在同一组件）
- push 被拒后强推 --force → 覆盖远程提交，禁止；普通分支用 pull --rebase
- 测试不跑就合并 → 产物可能编译失败/测试红；PR 合并前确认密钥扫描（GitGuardian）无告警
- 删除分支用 git branch -d（安全）而非 -D；本地 main 有未推送提交时不要随合并一起推（先与用户确认）
- **`gh pr merge --delete-branch` 删本地工作分支 + 远端分支，但不删 remote-tracking 引用（`origin/xxx`）**——`git branch -r` 仍会看到它，这是陈旧引用不是真实分支；需 `git fetch --prune` 才会清掉。删分支后看到 `origin/xxx` 残留别误判没删干净，也别再 `git branch -d` 去删（本地工作分支已没了会报 not found）
- 合并过程中 dev server/其他终端可能 checkout 到别的分支造成状态漂移，操作前确认 git branch --show-current

## Verification
1. 路径 A（direct push）：git push origin main 成功且 git status -sb 无 ahead/behind
2. 路径 B（PR）：PR state=MERGED（gh pr view <PR号> --json state）且 git fetch origin 后 git log origin/main 能看到功能提交；远程分支已自动删除（ls-remote 无输出）；本地工作分支已随 `--delete-branch` 删除（git branch 无该分支）。清 remote-tracking 引用：git fetch --prune 后 git branch -r 无该分支
3. 合并所在工作区同步：在用于合并的 checkout/worktree 中更新 main 并确认 status 无 ahead/behind；隔离 worktree 路线不得 checkout 或改动原用户工作区
4. 验证命令通过（单元测试/构建/对应数据脚本）；grep -rn '<<<<<<<' 冲突目标文件无残留标记
5. 若删本地分支：git branch 列表无功能分支（走 PR 的 `--delete-branch` 已自动删，无需再手动删）；git branch -r 在 git fetch --prune 后无对应 remote-tracking 引用；git branch -d 已合并校验
