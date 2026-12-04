#!/usr/bin/env node
// cross-check 派发脚本：把任务派给 codex / agy / claude，在一次性隔离副本里运行，收回结果。
// 无第三方依赖，Node 18+。用法见 --help。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const AGENTS = ['codex', 'agy', 'claude'];
const ALIAS = { codex: 'codex', agy: 'agy', gemini: 'agy', antigravity: 'agy', claude: 'claude' };
const normAgent = (s) => ALIAS[String(s || '').trim().toLowerCase()] || null;
const MODES = ['review', 'draft', 'verify', 'exec'];
const ROOT = path.join(os.tmpdir(), 'cross-check');
const RESULTS = path.join(ROOT, 'results');
const TASK_NAME = '_cross-check-task.md';
// 开头的标记让协作方会话的标题可识别（agy 用提示词当标题），兜底清理只认带这个标记的会话
const PROMPT_TAG = '[cross-check]';
const PROMPT = `${PROMPT_TAG} 读取当前目录下的 ${TASK_NAME}，严格按其中的要求完成任务。你的最终回复就是交回的完整答复，用中文。`;
const IS_WIN = process.platform === 'win32';
const PID_TAG = `p${process.pid}`; // 资源名里带上本进程 PID，兜底清理时跳过仍在运行的调用

// 默认模型和档位（所有模式通用）。优先级：--model/--effort > 环境变量 CROSS_CHECK_<AGENT>_MODEL/_EFFORT > 这里。
// 默认模型不可用时自动退回该工具自己的默认模型重试一次；用户显式指定的不退回。
const DEFAULTS = {
  codex: { model: 'gpt-6-astra', effort: 'high' },
  agy: { model: 'gemini-4-neon-high', effort: '' }, // agy 的档位写在模型名后缀里，见 agyModel()
  claude: { model: 'claude-opus-5-5', effort: 'high' },
};
const MODEL_UNAVAILABLE = /model[^\n]{0,80}(not found|unknown|not available|unavailable|unsupported|does not exist|may not exist|not supported|not recognized|no access)|is not recognized as a known model|issue with the selected model|(unknown|unsupported) model|not have access to (this|the) model|requires usage credits|模型[^\n]{0,20}(不存在|不可用|无效)/i;

const HELP = `cross-check 派发脚本

用法：
  node dispatch.mjs --new-task
  node dispatch.mjs <目标> --self <claude|codex|agy> --task-file <任务单> [选项] [材料...]
  node dispatch.mjs --check [--live]

--new-task         打印一个新任务单的路径（在 ${ROOT} 下）。主 agent 把任务单写到这里，派发结束后脚本自动删除它。

目标：codex、agy（别名 gemini、antigravity）、claude，可用逗号连多个；others = 除 --self 外的两家。多家并行运行。

选项：
  --self <名>        当前主 agent 是谁（必填，派发时排除自己）
  --mode <模式>      review（默认，审查）| draft（独立方案）| verify（核对结论）| exec（在隔离副本里改，交回补丁）
  --write            等同 --mode exec
  --task-file <文件> 任务单（UTF-8 文本），必填
  --base <目录>      项目目录，默认当前目录
  --model <值>       模型；多目标时用 agent=模型，可重复，如 --model codex=gpt-6.2-sol
  --effort <值>      推理档位 low|medium|high|xhigh|max；多目标时同样可写 agent=档位。
                     agy 的档位会换进模型名后缀（如 gemini-4-neon-high → gemini-4-neon-xhigh）
                     不写时用默认：codex gpt-6-astra/high，agy gemini-4-neon-high，claude claude-opus-5-5/high
                     （环境变量 CROSS_CHECK_<CODEX|AGY|CLAUDE>_MODEL / _EFFORT 可覆盖默认）
  --timeout <秒>     每家超时，默认 900
  --keep             保留隔离副本（排查用）
  材料               相对 --base 的文件或目录，必须在 --base 之内；写进任务单作为重点；非 git 目录时只复制这些

--check            检查三家是否安装、是否登录；加 --live 再让每家用默认模型回一句话，确认真能调通

输出：结果写到 ${RESULTS}，exec 模式另存 .patch（路径相对仓库根目录，或非 git 时相对 --base），保留 3 天。
清理：副本、临时对象库、配置、claude 项目目录、agy 会话在每次运行结束（包括出错、Ctrl+C）时删除；
      异常中断的残留在下次运行时清掉（对应进程已不在且超过 1 小时）；结果和任务单超过 3 天删除。
退出码：0 全部成功；1 有失败；2 用法错误或被拒绝；3 只读模式下发现副本被改动。
环境变量 CROSS_CHECK_DEPTH 已设置时拒绝派发（防止连锁派发）。`;

// ---------- 小工具 ----------
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const rand = () => crypto.randomBytes(3).toString('hex');

// 去掉调用环境里的 GIT_*（如钩子里带进来的 GIT_INDEX_FILE / GIT_DIR），避免脚本和协作方的 git 命令落到真实仓库
function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^GIT_/i.test(k)) delete env[k];
  return Object.assign(env, extra);
}

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024 * 1024, ...opts });
  const empty = opts.encoding === 'buffer' ? Buffer.alloc(0) : '';
  if (r.stdout == null) r.stdout = empty;
  if (r.stderr == null) r.stderr = empty;
  if (r.status == null) r.status = -1;
  return r;
}
// 固定输出格式，不受用户全局 git 配置（外部 diff、noprefix、颜色、路径转义）影响
// core.hooksPath 指向不存在的目录：建 worktree、暂存时不触发被审仓库自己的 git 钩子（post-checkout 等）
const GIT_FIXED = ['-c', 'color.ui=never', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', '-c', 'core.quotepath=false',
  '-c', `core.hooksPath=${path.join(ROOT, 'no-hooks')}`];
// GIT_LFS_SKIP_SMUDGE：检出时不去下载 LFS 大文件
const git = (cwd, args, { env = {}, ...opts } = {}) => sh('git', [...GIT_FIXED, '-C', cwd, ...args], { env: cleanEnv({ GIT_LFS_SKIP_SMUDGE: '1', ...env }), ...opts });
const DIFF_FLAGS = ['--no-ext-diff', '--no-color', '--no-renames'];

class UsageError extends Error {}
function must(r, what) {
  if (r.status !== 0) throw new Error(`${what}失败：${String(r.stderr).trim().slice(0, 600) || `退出码 ${r.status}`}`);
  return r;
}

// Windows 上 npm/pnpm 装的命令是 .cmd 外壳，Node 不经 shell 起不来：读出它指向的 js，用 node 直接跑
function resolveBin(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter).map((d) => d.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean);
  if (IS_WIN) {
    for (const d of dirs) {
      const exe = path.join(d, `${name}.exe`);
      if (fs.existsSync(exe)) return { cmd: exe, pre: [] };
      const shim = path.join(d, `${name}.cmd`);
      if (fs.existsSync(shim)) {
        const m = fs.readFileSync(shim, 'utf8').match(/%~?dp0%?\\?([^"%\r\n]+?\.[cm]?js)\b/i);
        if (m) {
          const js = path.join(d, m[1]);
          if (fs.existsSync(js)) return { cmd: process.execPath, pre: [js] };
        }
      }
    }
    return null;
  }
  for (const d of dirs) {
    const p = path.join(d, name);
    try { if (fs.statSync(p).isFile()) { fs.accessSync(p, fs.constants.X_OK); return { cmd: p, pre: [] }; } } catch { /* 继续找 */ }
  }
  return null;
}

// ---------- 运行状态与统一清理 ----------
// 所有子进程、副本、临时文件都登记在这里；正常结束、出错、process.exit、Ctrl+C、关终端都会走 cleanupAll
const STATE = { children: new Set(), workspaces: [], paths: [], agyConvs: [], keep: false, done: false };

function killTree(child) {
  if (!child.pid || child.exitCode != null) return;
  if (IS_WIN) sh('taskkill', ['/PID', String(child.pid), '/T', '/F']);
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* 已退出 */ } } }
}

function cleanupAll() {
  if (STATE.done) return;
  STATE.done = true;
  for (const c of STATE.children) killTree(c); // 先停协作方，再删它们正在用的目录
  for (const w of STATE.workspaces) { if (!STATE.keep) { try { removeWorkspace(w); } catch { /* 下次兜底 */ } } }
  for (const p of STATE.paths) rmrf(p);
  try { deleteAgyConversations(STATE.agyConvs.splice(0)); } catch { /* 下次兜底 */ }
}
process.on('exit', cleanupAll);
for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  try { process.on(sig, () => { cleanupAll(); process.exit(code); }); } catch { /* 平台不支持该信号 */ }
}

function runAsync(bin, args, { cwd, env, timeoutSec }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(bin.cmd, [...bin.pre, ...args], { cwd, env, windowsHide: true, detached: !IS_WIN, stdio: ['ignore', 'pipe', 'pipe'] });
    STATE.children.add(child);
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutSec * 1000);
    const done = (code, extra = '') => { clearTimeout(timer); STATE.children.delete(child); resolve({ code, stdout, stderr: stderr + extra, timedOut, secs: (Date.now() - t0) / 1000 }); };
    child.on('error', (e) => done(-1, `\n${e.message}`));
    child.on('close', (code) => done(code));
  });
}

// ---------- 清理 ----------
const KEEP_DAYS = 3;
const STALE_HOURS = 1;
const DAY = 86400e3, HOUR = 3600e3;
const ageMs = (p) => { try { return Date.now() - fs.statSync(p).mtimeMs; } catch { return 0; } };
const rmrf = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* 忽略 */ } };
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// 名字里带 -p<PID>- 且该进程还活着的，是另一次正在运行的调用，不能删
function isStale(name, p, hours = STALE_HOURS) {
  const m = name.match(/-p(\d+)-/);
  if (m && pidAlive(Number(m[1]))) return false;
  return ageMs(p) > hours * HOUR;
}

fs.mkdirSync(RESULTS, { recursive: true });
let REAL_ROOT = ROOT;
try { REAL_ROOT = fs.realpathSync.native(ROOT); } catch { /* 用原路径 */ }

// claude -p 会在 <配置目录>/projects/ 下按工作目录建项目目录（即使不保存会话）。
// 目录名按真实路径算（macOS 的 /var → /private/var），两种写法都处理
const CLAUDE_PROJECTS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const claudeSlug = (dir) => dir.replace(/[^a-zA-Z0-9]/g, '-');
const CLAUDE_WS_PREFIXES = [...new Set([ROOT, REAL_ROOT].map((r) => `${claudeSlug(r)}-ws-`))];
const claudeDirsFor = (ws) => [...new Set([ws, path.join(REAL_ROOT, path.relative(ROOT, ws))].map((p) => path.join(CLAUDE_PROJECTS, claudeSlug(p))))];

// agy 每次运行都会保存一份会话（约 0.5 MB），用完按 ID 删掉；没拿到 ID 的按标题标记兜底清理
const AGY_HOME = path.join(os.homedir(), '.gemini', 'antigravity-cli');
function deleteAgyConversations(ids) {
  ids = ids.filter((id) => /^[0-9a-f-]{36}$/.test(id));
  if (!ids.length) return;
  const bin = resolveBin('agy');
  if (bin) sh(bin.cmd, [...bin.pre, 'conversations', 'clean', '-y', ...ids], { timeout: 60000 });
  // clean 只删会话库，留下 brain/<id>（对话记录，几十 KB）和 presence/<id>.lock；这些 ID 都是本脚本建的，一并删掉
  for (const id of ids) {
    rmrf(path.join(AGY_HOME, 'brain', id));
    rmrf(path.join(AGY_HOME, 'presence', `${id}.lock`));
  }
}
function sweepAgy() {
  const bin = resolveBin('agy');
  if (!bin) return;
  const list = sh(bin.cmd, [...bin.pre, 'conversations', 'list'], { timeout: 60000 }).stdout;
  const ids = [];
  for (const line of list.split('\n')) {
    // ID  SIZE  MODIFIED(本地时间 yyyy-mm-dd HH:MM)  STATUS  TITLE
    const m = line.match(/^([0-9a-f-]{36})\s+\S+\s+\S+\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s+(\S+)\s+(.*)$/);
    if (!m || m[3] !== 'idle' || !m[4].trim().startsWith(PROMPT_TAG)) continue;
    if (Date.now() - new Date(m[2].replace(' ', 'T')).getTime() > STALE_HOURS * HOUR) ids.push(m[1]);
  }
  deleteAgyConversations(ids);
}

// 删一个残留的 git worktree 副本：先删目录，再在它所属的仓库里 prune 掉登记信息
function removeWorktreeDir(ws) {
  let common = null;
  try {
    const m = fs.readFileSync(path.join(ws, '.git'), 'utf8').match(/^gitdir:\s*(.+)$/m);
    if (m) common = path.resolve(ws, m[1].trim(), '..', '..'); // <仓库>/.git/worktrees/<名> → <仓库>/.git；相对路径按副本解析
  } catch { /* 不是 worktree */ }
  rmrf(ws);
  if (common && fs.existsSync(common)) sh('git', [`--git-dir=${common}`, 'worktree', 'prune'], { env: cleanEnv() });
}

function sweepOld() {
  for (const e of fs.readdirSync(ROOT)) {
    const p = path.join(ROOT, e);
    if (/^(ws|tmp|cfg|obj)-/.test(e)) {
      if (!isStale(e, p)) continue;
      if (e.startsWith('ws-')) removeWorktreeDir(p); else rmrf(p);
    } else if (/^task-/.test(e) && ageMs(p) > KEEP_DAYS * DAY) rmrf(p);
  }
  for (const e of fs.readdirSync(RESULTS)) {
    const p = path.join(RESULTS, e);
    if (ageMs(p) > KEEP_DAYS * DAY) rmrf(p);
  }
  try {
    for (const e of fs.readdirSync(CLAUDE_PROJECTS)) {
      if (CLAUDE_WS_PREFIXES.some((pre) => e.startsWith(pre)) && isStale(e, path.join(CLAUDE_PROJECTS, e))) rmrf(path.join(CLAUDE_PROJECTS, e));
    }
  } catch { /* 没有 claude 配置目录 */ }
  sweepAgy();
}

// ---------- 隔离副本 ----------
const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next', 'target', '.claude', '.codex', '.gemini', '.agents', '.cursor', '.idea', '.vs']);
const SECRET_RE = /(^\.env(\..*)?$)|(\.(pem|key|p12|pfx|keystore|jks)$)|(^id_(rsa|ed25519|ecdsa|dsa)$)|(^credentials(\.json)?$)|(^\.npmrc$)|(^\.pypirc$)|(^\.netrc$)|(secrets?\.(json|ya?ml|toml)$)/i;
const isSecret = (f) => SECRET_RE.test(path.basename(f)) && !/\.(example|sample|template)$/i.test(f);

// isRoot：主 agent 明确点名的材料本身不受 SKIP_DIRS 限制（例如点名了 build 目录）
function copyFiltered(src, dst, skipped, isRoot = false) {
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink()) { skipped.push(`${src}（符号链接）`); return; }
  if (st.isDirectory()) {
    if (!isRoot && SKIP_DIRS.has(path.basename(src))) { skipped.push(`${src}（目录已排除）`); return; }
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src)) copyFiltered(path.join(src, e), path.join(dst, e), skipped);
    return;
  }
  if (isSecret(src)) { skipped.push(`${src}（疑似凭据）`); return; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

// 材料必须在 --base 之内（防止 ../ 或其他盘符把文件复制到副本外）；返回相对 --base 的路径
function checkMaterials(base, materials) {
  const absBase = path.resolve(base);
  return materials.map((m) => {
    const src = path.resolve(absBase, m);
    const rel = path.relative(absBase, src);
    if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new UsageError(`材料 ${m} 不在 --base（${absBase}）之内`);
    return { src, rel: rel || '.' };
  });
}

// 建工作区。git 项目：worktree 检出 HEAD，再按字节把未提交改动（含删除、冲突中的文件、非 UTF-8 文件）和未跟踪文件复制进去；
// 否则只复制材料。worktree 和真实仓库共用对象库，所以副本里的 git 操作一律改写到临时对象库（obj-*/objects），读时借用真实仓库。
function makeWorkspace(base, mats, agent) {
  const id = `${stamp()}-${agent}-${PID_TAG}-${rand()}`;
  const ws = path.join(ROOT, `ws-${id}`);
  const scratch = path.join(ROOT, `obj-${id}`);
  fs.mkdirSync(scratch, { recursive: true });
  const skipped = [];
  const absBase = path.resolve(base);
  const top = git(absBase, ['rev-parse', '--show-toplevel']);
  const repo = top.status === 0 ? path.resolve(top.stdout.trim()) : null;
  const hasHead = repo && git(repo, ['rev-parse', '--verify', 'HEAD']).status === 0;

  if (hasHead) {
    const w = { ws, scratch, kind: 'worktree', repo, sub: path.relative(repo, absBase) || '.', skipped, gitEnv: {} };
    STATE.workspaces.push(w); // 先登记，后面任何一步失败都能清掉
    const common = git(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    const objects = path.join(scratch, 'objects');
    for (const d of ['pack', 'info']) fs.mkdirSync(path.join(objects, d), { recursive: true });
    w.gitEnv = { GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: path.join(common.status === 0 ? common.stdout.trim() : path.join(repo, '.git'), 'objects') };
    must(git(repo, ['worktree', 'add', '--detach', ws, 'HEAD']), '建 git worktree ');

    // 已跟踪文件的未提交改动：按字节复制工作区里的文件，删除的就删除（不走 diff/apply，避开编码、外部 diff、冲突的问题）
    const ns = must(git(repo, ['diff', 'HEAD', '--name-status', '-z', ...DIFF_FLAGS]), '列出未提交改动');
    const tok = ns.stdout.split('\0').filter(Boolean);
    for (let i = 0; i + 1 < tok.length; i += 2) {
      const [status, f] = [tok[i], tok[i + 1]];
      const src = path.join(repo, f), dst = path.join(ws, f);
      if (status.startsWith('D')) { rmrf(dst); continue; }
      let st;
      try { st = fs.lstatSync(src); } catch { rmrf(dst); continue; }
      if (st.isDirectory()) { skipped.push(`${f}（子模块，内容未带入）`); continue; }
      if (st.isSymbolicLink()) { skipped.push(`${f}（符号链接）`); continue; }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    // 未跟踪文件（不含被 gitignore 的）
    const untracked = must(git(repo, ['ls-files', '--others', '--exclude-standard', '-z']), '列出未跟踪文件').stdout.split('\0').filter(Boolean);
    for (const f of untracked) {
      try { copyFiltered(path.join(repo, f), path.join(ws, f), skipped); } catch (e) { skipped.push(`${f}（${e.message}）`); }
    }
    // 已提交进仓库的疑似凭据也从副本里删掉
    const tracked = must(git(ws, ['ls-files', '-z'], { env: w.gitEnv }), '列出副本文件').stdout.split('\0').filter(Boolean);
    for (const f of tracked) if (isSecret(f)) { rmrf(path.join(ws, f)); skipped.push(`${f}（已提交进仓库的疑似凭据，已从副本移除）`); }
    // 子模块不带入
    if (fs.existsSync(path.join(repo, '.gitmodules'))) skipped.push('子模块（.gitmodules）的内容没有带入副本');
    w.materials = mats.map((m) => path.join(w.sub, m.rel).replace(/\\/g, '/').replace(/^\.\//, ''));
    return w;
  }

  // 非 git（或还没有提交的仓库）：只复制材料，副本里自建 git 仓库算改动
  if (!mats.length) throw new UsageError('不是带提交的 git 项目时必须列出材料（文件或目录）');
  const w = { ws, scratch, kind: 'copy', repo: null, sub: '.', skipped, gitEnv: {} };
  STATE.workspaces.push(w);
  fs.mkdirSync(ws, { recursive: true });
  for (const m of mats) {
    if (!fs.existsSync(m.src)) { skipped.push(`${m.rel}（不存在）`); continue; }
    copyFiltered(m.src, m.rel === '.' ? ws : path.join(ws, m.rel), skipped, true);
  }
  must(git(ws, ['init', '-q']), '在副本里初始化 git ');
  w.materials = mats.map((m) => m.rel.replace(/\\/g, '/'));
  return w;
}

// 基线：把副本当前状态写成一棵不可变的树（writes 到临时对象库）。
// 结束时用独立的临时暂存区读入工作区，与基线树比较——协作方自己 git add/commit/reset 都不影响结果，删除也能看到。
const wsGit = (w, args, env = {}, opts = {}) => git(w.ws, args, { env: { ...w.gitEnv, ...env }, ...opts });
function stageBaseline(w) {
  // 用副本自己的暂存区（检出时已带文件状态缓存，大仓库里没改的文件不必重新读取和写对象）
  must(wsGit(w, ['add', '-A', '-f', '--', '.']), '记录基线');
  w.baseTree = must(wsGit(w, ['write-tree']), '写基线树').stdout.trim();
  // 复制一份留给最后比较用：协作方之后对副本暂存区做什么都影响不到这份
  const idx = path.resolve(w.ws, must(wsGit(w, ['rev-parse', '--git-path', 'index']), '定位暂存区').stdout.trim());
  fs.copyFileSync(idx, path.join(w.scratch, 'final.index'));
}
function changesSinceBaseline(w, readOnly) {
  const env = { GIT_INDEX_FILE: path.join(w.scratch, 'final.index') };
  // 只读模式连被忽略的文件也算（任何改动都要报）；可写模式遵守 .gitignore（构建产物不进补丁）
  must(wsGit(w, ['add', '-A', ...(readOnly ? ['-f'] : []), '--', '.'], env), '收集改动');
  const stat = must(wsGit(w, ['diff', '--cached', '--stat', ...DIFF_FLAGS, w.baseTree], env), '统计改动').stdout.trim();
  const patch = must(wsGit(w, ['diff', '--cached', '--binary', ...DIFF_FLAGS, '--src-prefix=a/', '--dst-prefix=b/', w.baseTree], env, { encoding: 'buffer' }), '生成补丁').stdout;
  return { stat, patch };
}

function removeWorkspace(w) {
  if (w.kind === 'worktree') {
    git(w.repo, ['worktree', 'remove', '--force', w.ws]);
    git(w.repo, ['worktree', 'prune']);
  }
  rmrf(w.ws);
  rmrf(w.scratch);
  for (const d of claudeDirsFor(w.ws)) rmrf(d);
}

// ---------- 任务单 ----------
const MODE_SPEC = {
  review: `## 你的角色：独立审查者
找出成果里的问题。只报你有依据的问题，按严重程度分两级：
- **严重**：会导致错误、数据丢失、安全问题、需求没满足，必须改。
- **建议**：可读性、可维护性、更好的做法，可改可不改。
每条写：位置（文件:行，或章节）、问题、依据（引用代码或原文）、修改建议、置信度（高/中/低）。拿不准的标“推测”。
没发现严重问题就直说，不要为了凑数挑刺。`,
  draft: `## 你的角色：独立方案作者
不参考任何现成答案，独立给出你的方案。写清：
- 核心思路（先一句话概括）
- 具体做法（步骤、关键设计、涉及的文件或模块）
- 优点、风险和代价、不适用的情况
- 你考虑过但放弃的备选及原因`,
  verify: `## 你的角色：独立核对者
对任务单里给出的结论、诊断或说法，独立查证并判断：**成立 / 不成立 / 部分成立 / 无法判断**。
先给判断，再给依据（引用代码、数据或原文，写清位置）；不成立的给出你认为正确的结论；无法判断的说明还缺什么信息。
不要因为结论是别人给的就倾向于同意。`,
  exec: `## 你的角色：执行者
在当前目录（一个一次性的隔离副本）里直接改文件完成任务。只改完成任务必需的文件，不要顺手重构，不要提交 git。
完成后在最终回复里写：改了哪些文件、每处为什么这样改、你没把握或没做完的地方、建议主 agent 怎么验证。`,
};

function buildTask(mode, userTask, w, readOnly) {
  const lines = [
    `# cross-check 任务（模式：${mode}）`,
    '',
    '你被另一个 AI agent（主 agent）调用，做交叉验证。主 agent 会逐条核实你的意见，所以请给出能核实的依据，不要空泛表态。',
    readOnly
      ? '**这是只读任务**：只读取文件、给出意见，不要尝试创建、修改、删除任何文件，也不要运行会改动文件的命令。'
      : '**你可以修改当前目录下的文件**，但不要运行会访问网络或影响本目录以外的命令。',
    '当前目录是项目的一份隔离副本，文件路径都相对当前目录；主 agent 看不到你的过程，只看到你的最终回复。',
    '',
    MODE_SPEC[mode],
    '',
  ];
  if (w.sub && w.sub !== '.') lines.push(`主 agent 是在项目的 \`${w.sub.replace(/\\/g, '/')}\` 子目录里发起的。`, '');
  if (w.materials.length) lines.push('## 重点材料（相对当前目录）', ...w.materials.map((m) => `- \`${m}\``), '');
  lines.push('## 任务', '', userTask.trim(), '', '---', '最终回复只写结论内容本身，开头不要寒暄或叙述过程。');
  return lines.join('\n');
}

// ---------- 三家的调用 ----------
const CODEX_MODEL_RE = /^model:\s*(\S+)/m;
const cfgPath = (agent, ext) => { const p = path.join(ROOT, `cfg-${agent}-${PID_TAG}-${rand()}.${ext}`); STATE.paths.push(p); return p; };

async function callCodex(w, { readOnly, model, effort, timeoutSec, env }) {
  const bin = resolveBin('codex');
  if (!bin) return { error: '找不到 codex 命令（npm i -g @openai/codex，然后 codex login）' };
  const out = cfgPath('codex', 'txt');
  const args = ['exec', '-s', readOnly ? 'read-only' : 'workspace-write', '--ephemeral', '--skip-git-repo-check', '--color', 'never', '-C', w.ws, '-o', out];
  if (model) args.push('-m', model);
  if (effort) args.push('-c', `model_reasoning_effort="${effort}"`);
  args.push(PROMPT);
  const r = await runAsync(bin, args, { cwd: w.ws, env, timeoutSec });
  let text = '';
  try { text = fs.readFileSync(out, 'utf8'); } catch { /* 没写出来 */ }
  rmrf(out);
  const actual = (`${r.stderr}\n${r.stdout}`.match(CODEX_MODEL_RE) || [])[1] || '';
  return { r, text: text.trim(), actual, requested: model };
}

// agy 的档位写在模型名后缀里，同时传 --effort 会报“conflicts with --effort”：把档位换进模型名
function agyModel(model, effort) {
  const lv = effort === 'max' ? 'xhigh' : effort;
  const SUFFIX = /-(low|medium|high|xhigh)$/;
  if (model && SUFFIX.test(model)) return { model: lv ? model.replace(SUFFIX, `-${lv}`) : model, effort: '' };
  return { model, effort: lv };
}

// agy：权限规则拦写、命令、联网、MCP；规则管不到的间接工具（子代理、浏览器、搜索等）用工作区钩子拦
const AGY_INDIRECT = [
  'invoke_subagent', 'define_subagent', 'manage_subagents', 'swarm.*', 'schedule', 'send_message', 'manage_inbox', 'manage_task',
  'generate_image', 'delete_knowledge', 'run_workflow', 'call_mcp_tool', 'read_resource', 'list_resources',
  'search_web', 'read_url_content', 'search_marketplace', 'list_plugin_accounts', 'ask_custom_permission',
  'open_browser_url', 'read_browser_page', 'list_browser_pages', 'click_browser_pixel', 'execute_browser_javascript',
  'capture_browser_.*', 'browser_.*', 'run_command', 'command_status', 'send_command_input', 'notebook_execution',
];
const AGY_WRITE = ['edit_file', 'write_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content', 'sed_file', 'notebook_edit'];

// 整份覆盖副本里的 .agents/hooks.json：不执行被审仓库自带的钩子
function writeAgyHooks(ws, readOnly) {
  const matcher = (readOnly ? [...AGY_WRITE, ...AGY_INDIRECT] : AGY_INDIRECT).join('|');
  const deny = 'node -e "process.stdout.write(JSON.stringify({decision:\\"deny\\",reason:\\"cross-check: 该工具在本次任务中被禁用\\"}))"';
  const file = path.join(ws, '.agents', 'hooks.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ 'cross-check-guard': { PreToolUse: [{ matcher, hooks: [{ type: 'command', command: deny, timeout: 10 }] }] } }, null, 2), 'utf8');
}

async function callAgy(w, { readOnly, model, effort, timeoutSec, env }) {
  const bin = resolveBin('agy');
  if (!bin) return { error: '找不到 agy 命令（安装 Antigravity CLI 后运行 agy 登录）' };
  const sel = agyModel(model, effort);
  const settings = cfgPath('agy', 'json');
  const deny = ['command(*)', 'execute_url(*)', 'mcp(*)'];
  if (readOnly) deny.unshift('write_file(*)');
  fs.writeFileSync(settings, JSON.stringify({ agentMode: '', toolPermission: 'request-review', allowNonWorkspaceAccess: false, permissions: { deny } }), 'utf8');
  const args = ['--settings', settings, '--print-timeout', `${timeoutSec}s`, '--output-format', 'json'];
  if (!readOnly) args.push('--mode', 'accept-edits');
  if (sel.model) args.push('--model', sel.model);
  if (sel.effort) args.push('--effort', sel.effort);
  args.push('-p', PROMPT); // -p 会把紧跟的下一个参数当提示词，必须放最后
  const r = await runAsync(bin, args, { cwd: w.ws, env, timeoutSec: timeoutSec + 60 });
  rmrf(settings);
  let res = null;
  try { res = JSON.parse(r.stdout.trim()); } catch { /* 下面按失败处理 */ }
  const convId = (res && res.conversation_id) || '';
  const requested = `${sel.model || ''}${sel.effort ? ` / ${sel.effort}` : ''}`;
  if (res && res.status === 'SUCCESS' && String(res.response || '').trim()) {
    return { r, text: String(res.response).trim(), actual: res.model || '', convId, requested };
  }
  return { r, error: res ? `状态 ${res.status}：${res.error || '没有回复'}` : null, convId, requested };
}

async function callClaude(w, { readOnly, model, effort, timeoutSec, env }) {
  const bin = resolveBin('claude');
  if (!bin) return { error: '找不到 claude 命令（安装 Claude Code 后运行 claude 登录）' };
  const settings = cfgPath('claude', 'json');
  const deny = ['Bash', 'PowerShell', 'WebFetch', 'WebSearch', 'Agent', 'NotebookEdit'];
  if (readOnly) deny.push('Edit', 'Write');
  fs.writeFileSync(settings, JSON.stringify({ permissions: { deny, additionalDirectories: [] } }), 'utf8');
  const tools = readOnly ? 'Read,Glob,Grep' : 'Read,Glob,Grep,Edit,Write';
  // --setting-sources user：不加载副本里的项目级设置（避免项目钩子被触发）；CLAUDE.md 仍会读到，作为项目规则
  const args = ['-p', PROMPT, '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config',
    '--setting-sources', 'user', '--settings', settings, '--permission-mode', readOnly ? 'manual' : 'acceptEdits'];
  if (model) args.push('--model', model);
  if (effort) args.push('--effort', effort);
  args.push('--tools', tools); // 可变长参数，放最后
  const r = await runAsync(bin, args, { cwd: w.ws, env, timeoutSec });
  rmrf(settings);
  let res = null;
  try { res = JSON.parse(r.stdout.trim()); } catch { /* 下面按失败处理 */ }
  if (res && !res.is_error && String(res.result || '').trim()) {
    return { r, text: String(res.result).trim(), actual: Object.keys(res.modelUsage || {}).join('、'), requested: model };
  }
  return { r, error: res && res.is_error ? String(res.result || res.subtype || '执行出错') : null, requested: model };
}

const CALL = { codex: callCodex, agy: callAgy, claude: callClaude };

// 给子进程用的环境：防连锁、去掉主 agent 的会话变量和 GIT_*、临时目录指到专用目录、git 对象写到临时对象库
function childEnv(tmpDir, w) {
  const env = cleanEnv({ ...((w && w.gitEnv) || {}), CROSS_CHECK_DEPTH: '1', TMP: tmpDir, TEMP: tmpDir, TMPDIR: tmpDir, NO_COLOR: '1' });
  for (const k of Object.keys(env)) {
    if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_') || k === 'CLAUDE_AGENT_SDK_VERSION') delete env[k];
  }
  return env;
}
function newTmp() { const p = path.join(ROOT, `tmp-${PID_TAG}-${rand()}`); fs.mkdirSync(p, { recursive: true }); STATE.paths.push(p); return p; }
const tail = (r) => (r ? `退出码 ${r.code}${r.timedOut ? '（超时）' : ''}：${`${r.stderr}\n${r.stdout}`.trim().slice(-800)}` : '未运行');

// ---------- --check ----------
async function check(live) {
  const rows = [];
  let bad = false;
  for (const a of AGENTS) {
    const bin = resolveBin(a);
    if (!bin) { rows.push(`✗ ${a}：未安装（PATH 上找不到）`); bad = true; continue; }
    const v = sh(bin.cmd, [...bin.pre, '--version'], { timeout: 30000 });
    let login = '';
    if (a === 'codex') { const s = sh(bin.cmd, [...bin.pre, 'login', 'status'], { timeout: 30000 }); login = s.status === 0 ? (s.stdout || s.stderr).trim() : '未登录：在终端运行 codex login'; }
    if (a === 'claude') { const s = sh(bin.cmd, [...bin.pre, 'auth', 'status'], { timeout: 30000 }); login = /"loggedIn":\s*true/.test(s.stdout) ? '已登录' : '未登录：在终端运行 claude 并登录'; }
    if (a === 'agy') { const s = sh(bin.cmd, [...bin.pre, 'models'], { timeout: 90000 }); login = s.status === 0 && /\t/.test(s.stdout) ? '已登录（能列出模型）' : '可能未登录：在终端运行 agy 并登录'; }
    rows.push(`✓ ${a}：${(v.stdout || v.stderr).trim().split('\n')[0]}；${login}`);
  }
  console.log(rows.join('\n'));
  if (live) {
    console.log('\n--live：让每家用默认模型在只读副本里回一句话……');
    sweepOld();
    const results = await Promise.all(AGENTS.filter((a) => resolveBin(a)).map(async (a) => {
      const id = `${stamp()}-check-${a}-${PID_TAG}-${rand()}`;
      const w = { ws: path.join(ROOT, `ws-${id}`), scratch: path.join(ROOT, `obj-${id}`), kind: 'copy', gitEnv: {} };
      STATE.workspaces.push(w);
      fs.mkdirSync(w.ws, { recursive: true });
      fs.writeFileSync(path.join(w.ws, TASK_NAME), '只回复两个字：在线', 'utf8');
      if (a === 'agy') writeAgyHooks(w.ws, true);
      const out = await CALL[a](w, { readOnly: true, model: DEFAULTS[a].model, effort: DEFAULTS[a].effort, timeoutSec: 300, env: childEnv(newTmp(), w) });
      if (out.convId) STATE.agyConvs.push(out.convId);
      if (!out.text) bad = true;
      return `${out.text ? '✓' : '✗'} ${a}：${out.text ? `${out.text.slice(0, 40)}（${out.r.secs.toFixed(0)} 秒${out.actual ? `，${out.actual}` : ''}）` : (out.error || tail(out.r))}`;
    }));
    cleanupAll();
    console.log(results.join('\n'));
  }
  process.exitCode = bad ? 1 : 0;
}

// ---------- 参数 ----------
function parseArgs(argv) {
  const o = { targets: null, self: null, mode: 'review', taskFile: null, base: process.cwd(), model: {}, effort: {}, timeout: 900, keep: false, materials: [], check: false, live: false, newTask: false };
  const perAgent = (store, v, flag) => {
    const m = v.match(/^([A-Za-z]+)=(.+)$/);
    if (!m) { store['*'] = v; return; }
    const a = normAgent(m[1]);
    if (!a) throw new UsageError(`${flag} ${v}：${m[1]} 不是已知的 agent（codex / agy / gemini / antigravity / claude）`);
    store[a] = m[2];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { if (i + 1 >= argv.length) throw new UsageError(`${a} 缺少值`); return argv[++i]; };
    if (a === '-h' || a === '--help') { console.log(HELP); process.exit(0); }
    else if (a === '--check') o.check = true;
    else if (a === '--live') o.live = true;
    else if (a === '--new-task') o.newTask = true;
    else if (a === '--self') { const v = next(); o.self = normAgent(v); if (!o.self) throw new UsageError(`--self ${v}：必须是 claude、codex 或 agy 之一`); }
    else if (a === '--mode') o.mode = next().toLowerCase();
    else if (a === '--write') o.mode = 'exec';
    else if (a === '--task-file') o.taskFile = next();
    else if (a === '--base') o.base = next();
    else if (a === '--model') perAgent(o.model, next(), a);
    else if (a === '--effort') perAgent(o.effort, next(), a);
    else if (a === '--timeout') o.timeout = Number(next());
    else if (a === '--keep') o.keep = true;
    else if (a.startsWith('--')) throw new UsageError(`未知选项 ${a}（看 --help）`);
    else if (!o.targets) o.targets = a;
    else o.materials.push(a);
  }
  return o;
}

// ---------- 主流程 ----------
async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (process.env.CROSS_CHECK_DEPTH) throw new UsageError('你自己就是被 cross-check 调用的一方（CROSS_CHECK_DEPTH 已设置），不能再派发。直接完成任务即可。');
  if (o.newTask) { console.log(path.join(ROOT, `task-${stamp()}-${rand()}.md`)); return; }
  if (o.check) return check(o.live);
  if (!o.targets) throw new UsageError('缺少目标（codex / agy / claude / others），看 --help');
  if (!o.self) throw new UsageError('--self 必填：claude、codex 或 agy');
  if (!MODES.includes(o.mode)) throw new UsageError(`--mode 必须是 ${MODES.join(' / ')} 之一`);
  if (!o.taskFile || !fs.existsSync(o.taskFile)) throw new UsageError('--task-file 缺失或文件不存在');
  if (!(o.timeout > 0)) throw new UsageError('--timeout 必须是正数');
  let targets = [];
  for (const t of o.targets.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (t.toLowerCase() === 'others') targets.push(...AGENTS.filter((a) => a !== o.self));
    else { const a = normAgent(t); if (!a) throw new UsageError(`未知目标 ${t}`); targets.push(a); }
  }
  targets = [...new Set(targets)];
  if (targets.includes(o.self)) throw new UsageError(`不能派给自己（${o.self}）。要换一家就改目标`);
  const mats = checkMaterials(o.base, o.materials);

  STATE.keep = o.keep;
  const readOnly = o.mode !== 'exec';
  const userTask = fs.readFileSync(o.taskFile, 'utf8');
  // 用 --new-task 生成的任务单由脚本负责删除；别处的文件不动
  const taskAbs = path.resolve(o.taskFile);
  if (path.dirname(taskAbs) === ROOT && /^task-/.test(path.basename(taskAbs))) STATE.paths.push(taskAbs);
  sweepOld();

  // 顺序建工作区（并发 git worktree add 会抢锁），再并行运行
  const jobs = targets.map((agent) => {
    const w = makeWorkspace(o.base, mats, agent);
    fs.writeFileSync(path.join(w.ws, TASK_NAME), buildTask(o.mode, userTask, w, readOnly), 'utf8');
    if (agent === 'agy') writeAgyHooks(w.ws, readOnly);
    stageBaseline(w);
    return { agent, w, tmp: newTmp() };
  });

  console.log(`cross-check：${o.self} → ${targets.join('、')}，模式 ${o.mode}${readOnly ? '（只读）' : '（隔离副本可写）'}，开始并行运行……`);
  const outcomes = await Promise.all(jobs.map(async ({ agent, w, tmp }) => {
    const KEY = agent.toUpperCase();
    const userModel = o.model[agent] || o.model['*'] || process.env[`CROSS_CHECK_${KEY}_MODEL`] || '';
    const userEffort = o.effort[agent] || o.effort['*'] || process.env[`CROSS_CHECK_${KEY}_EFFORT`] || '';
    let model = userModel || DEFAULTS[agent].model;
    let effort = userEffort || DEFAULTS[agent].effort;
    let fellBack = '';
    const call = async () => {
      let out;
      try { out = await CALL[agent](w, { readOnly, model, effort, timeoutSec: o.timeout, env: childEnv(tmp, w) }); }
      catch (e) { out = { error: e.message }; }
      if (out.convId) STATE.agyConvs.push(out.convId);
      return out;
    };
    let res = await call();
    const failText = `${res.error || ''}\n${res.r ? `${res.r.stderr}\n${res.r.stdout}` : ''}`;
    if (!res.text && !userModel && model && MODEL_UNAVAILABLE.test(failText)) {
      fellBack = res.requested || model;
      model = '';
      if (!userEffort) effort = '';
      res = await call();
    }
    let ch, chErr = '';
    try { ch = changesSinceBaseline(w, readOnly); } catch (e) { chErr = e.message; ch = { stat: '', patch: Buffer.alloc(0) }; }
    return { agent, w, effort, fellBack, res, ch, chErr };
  }));

  let exit = 0;
  const report = [];
  for (const { agent, w, effort, fellBack, res, ch, chErr } of outcomes) {
    const base = path.join(RESULTS, `${stamp()}-${agent}-${o.mode}-${rand()}`);
    const ok = Boolean(res.text);
    const warn = [];
    let patchFile = '';
    if (chErr) { warn.push(`无法计算协作方的改动（${chErr}）${readOnly ? '，不能确认副本没被改动' : '，没有补丁'}`); exit = Math.max(exit, 1); }
    if (ch.patch.length) {
      patchFile = `${base}.patch`;
      fs.writeFileSync(patchFile, ch.patch); // 按原始字节写，非 UTF-8 文件也不会损坏
      if (readOnly) { warn.push(`只读模式下副本被改动（改动已存为 ${patchFile}，真实项目未受影响）：\n${ch.stat}`); exit = Math.max(exit, 3); }
    } else if (!readOnly && ok && !chErr) warn.push('可写模式但没有产生任何改动');
    if (ok && res.r && (res.r.timedOut || res.r.code !== 0)) warn.push(`进程${res.r.timedOut ? '超时被结束' : `以退出码 ${res.r.code} 结束`}，回复可能不完整`);
    if (fellBack) warn.push(`默认模型 ${fellBack} 不可用，已改用 ${agent} 自己的默认模型重跑`);
    if (w.skipped.length) warn.push(`未带入副本：${w.skipped.slice(0, 20).join('；')}${w.skipped.length > 20 ? ` 等 ${w.skipped.length} 项` : ''}`);
    if (!ok) exit = Math.max(exit, 1);
    const secs = res.r ? res.r.secs.toFixed(0) : '0';
    const req = res.requested !== undefined ? res.requested : '';
    const modelLine = `请求 ${req || `${agent} 自身默认`}${agent !== 'agy' && effort ? ` / ${effort}` : ''}，实际 ${res.actual || '未确认'}`;
    const body = ok ? res.text : `（没有交回结果）${res.error || ''}\n${tail(res.r)}`;
    fs.writeFileSync(`${base}.md`, `# ${agent} · ${o.mode}\n\n- 模型：${modelLine}\n- 用时：${secs} 秒\n${warn.map((x) => `- 警告：${x}`).join('\n')}\n\n---\n\n${body}\n`, 'utf8');
    report.push([
      `\n========== ${agent} · ${o.mode} · ${ok ? '成功' : '失败'} · ${secs} 秒 · ${modelLine} ==========`,
      body,
      `---- 结果文件：${base}.md${patchFile ? `\n---- 补丁：${patchFile}` : ''}`,
      ...warn.map((x) => `---- 警告：${x}`),
    ].join('\n'));
  }
  if (o.keep) report.push(`\n（--keep：副本保留在 ${jobs.map((j) => j.w.ws).join('、')}，用完手动删除${jobs.some((j) => j.w.kind === 'worktree') ? '，并在项目里运行 git worktree prune' : ''}）`);
  cleanupAll();
  console.log(report.join('\n'));
  process.exitCode = exit;
}

main().catch((e) => {
  console.error(`cross-check: ${e instanceof UsageError ? e.message : (e.stack || e.message)}`);
  process.exitCode = e instanceof UsageError ? 2 : 1;
  cleanupAll();
});
