#!/usr/bin/env node
// cross-check 派发脚本：把任务派给 codex / agy / claude，在一次性隔离副本里运行，收回结果。
// 无第三方依赖，Node 18+。用法见 --help。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const AGENTS = ['codex', 'agy', 'claude'];
const MODES = ['review', 'draft', 'verify', 'exec'];
const ROOT = path.join(os.tmpdir(), 'cross-check');
const RESULTS = path.join(ROOT, 'results');
const TASK_NAME = '_cross-check-task.md';
const PROMPT = `读取当前目录下的 ${TASK_NAME}，严格按其中的要求完成任务。你的最终回复就是交回的完整答复，用中文。`;
const IS_WIN = process.platform === 'win32';

// 默认模型和档位（所有模式通用）。优先级：--model/--effort > 环境变量 CROSS_CHECK_<AGENT>_MODEL/_EFFORT > 这里。
// 默认模型不可用时自动退回该工具自己的默认模型重试一次；用户显式指定的不退回。
const DEFAULTS = {
  codex: { model: 'gpt-6-astra', effort: 'high' },
  agy: { model: 'gemini-4-neon-high', effort: '' }, // agy 的档位写在模型名里
  claude: { model: 'claude-opus-5-5', effort: 'high' },
};
const MODEL_UNAVAILABLE = /model[^\n]{0,80}(not found|unknown|invalid|not available|unavailable|unsupported|does not exist|may not exist|not supported|not recognized|no access)|issue with the selected model|(unknown|invalid|unsupported) model|not have access to (this|the) model|requires usage credits|模型[^\n]{0,20}(不存在|不可用|无效)/i;

const HELP = `cross-check 派发脚本

用法：
  node dispatch.mjs --check [--live]
  node dispatch.mjs <目标> --self <claude|codex|agy> --task-file <任务单> [选项] [材料...]

目标：codex、agy、claude，可用逗号连多个；others = 除 --self 外的两家。多家并行运行。

选项：
  --self <名>        当前主 agent 是谁（必填，派发时排除自己）
  --mode <模式>      review（默认，审查）| draft（独立方案）| verify（核对结论）| exec（在隔离副本里改，交回补丁）
  --write            等同 --mode exec
  --task-file <文件> 任务单（UTF-8 文本），必填
  --base <目录>      项目目录，默认当前目录
  --model <值>       模型；多目标时用 agent=模型，可重复，如 --model codex=gpt-6.2-sol
  --effort <值>      推理档位 low|medium|high|xhigh|max；多目标时同样可写 agent=档位
                     不写时用默认：codex gpt-6-astra/high，agy gemini-4-neon-high，claude claude-opus-5-5/high
                     （环境变量 CROSS_CHECK_<CODEX|AGY|CLAUDE>_MODEL / _EFFORT 可覆盖默认）
  --timeout <秒>     每家超时，默认 900
  --keep             保留隔离副本（排查用）
  材料               相对 --base 的文件或目录，写进任务单作为重点；非 git 目录时只复制这些

--check            检查三家是否安装、是否登录；加 --live 再让每家回一句话，确认真能调通

输出：结果写到 ${RESULTS}，exec 模式另存 .patch，保留 3 天。
清理：副本、临时对象库、claude 项目目录、agy 会话在每次运行结束时删除；异常中断的残留超过 1 小时、结果超过 3 天，下次运行时自动清掉。
退出码：0 全部成功；1 有失败；2 用法错误或被拒绝；3 只读模式下发现副本被改动。
环境变量 CROSS_CHECK_DEPTH 已设置时拒绝派发（防止连锁派发）。`;

// ---------- 小工具 ----------
const die = (msg, code = 2) => { console.error(`cross-check: ${msg}`); process.exit(code); };
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const rand = () => crypto.randomBytes(3).toString('hex');
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024, ...opts });
const git = (cwd, args, opts = {}) => sh('git', ['-C', cwd, ...args], opts);

// Windows 上 npm 装的 codex 是 .cmd 外壳，Node 不经 shell 起不来：读出它指向的 js，用 node 直接跑
function resolveBin(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  if (IS_WIN) {
    for (const d of dirs) {
      const exe = path.join(d, `${name}.exe`);
      if (fs.existsSync(exe)) return { cmd: exe, pre: [] };
      const shim = path.join(d, `${name}.cmd`);
      if (fs.existsSync(shim)) {
        const m = fs.readFileSync(shim, 'utf8').match(/%dp0%\\?([^"%]+?\.js)/i);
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
    try { fs.accessSync(p, fs.constants.X_OK); return { cmd: p, pre: [] }; } catch { /* 继续找 */ }
  }
  return null;
}

// 给子进程用的环境：防连锁、去掉主 agent 的会话变量、临时目录指到专用目录
// gitEnv：worktree 副本的临时对象库，协作方自己跑 git 时也不会往真实仓库写对象
function childEnv(tmpDir, w) {
  const env = { ...process.env, ...((w && w.gitEnv) || {}), CROSS_CHECK_DEPTH: '1', TMP: tmpDir, TEMP: tmpDir, TMPDIR: tmpDir, NO_COLOR: '1' };
  for (const k of Object.keys(env)) {
    if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_') || k === 'CLAUDE_AGENT_SDK_VERSION') delete env[k];
  }
  return env;
}

function killTree(child) {
  if (!child.pid) return;
  if (IS_WIN) sh('taskkill', ['/PID', String(child.pid), '/T', '/F']);
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* 已退出 */ } } }
}

function runAsync(bin, args, { cwd, env, timeoutSec }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(bin.cmd, [...bin.pre, ...args], { cwd, env, windowsHide: true, detached: !IS_WIN, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutSec * 1000);
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: `${stderr}\n${e.message}`, timedOut, secs: (Date.now() - t0) / 1000 }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut, secs: (Date.now() - t0) / 1000 }); });
  });
}

// ---------- 清理 ----------
// 保留策略：副本、临时目录、配置、对象库、各家留下的会话痕迹在每次运行结束时立即删除；
// 异常中断留下的残留超过 STALE_HOURS 小时、结果文件超过 KEEP_DAYS 天，在下次运行时清掉。
const KEEP_DAYS = 3;
const STALE_HOURS = 1; // 大于单次最长运行时间（默认超时 15 分钟），不会误删正在跑的另一次调用
const DAY = 86400e3, HOUR = 3600e3;
const ageMs = (p) => { try { return Date.now() - fs.statSync(p).mtimeMs; } catch { return 0; } };
const rmrf = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* 忽略 */ } };

// claude -p 会在 <配置目录>/projects/ 下按工作目录建一个项目目录（即使不保存会话），用完删掉
const CLAUDE_PROJECTS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const claudeSlug = (dir) => dir.replace(/[^a-zA-Z0-9]/g, '-');
const CLAUDE_WS_PREFIX = `${claudeSlug(ROOT)}-ws-`;

// agy 每次运行都会保存一份会话（约 0.5 MB），用完按 ID 删掉；没拿到 ID 的按标题兜底清理
const AGY_HOME = path.join(os.homedir(), '.gemini', 'antigravity-cli');
function deleteAgyConversations(ids) {
  if (!ids.length) return;
  const bin = resolveBin('agy');
  if (!bin) return;
  sh(bin.cmd, [...bin.pre, 'conversations', 'clean', '-y', ...ids], { timeout: 60000 });
  // clean 只删会话库，留下 brain/<id>（对话记录，几十 KB）和 presence/<id>.lock；这些 ID 都是本脚本建的，一并删掉
  for (const id of ids) {
    if (!/^[0-9a-f-]{36}$/.test(id)) continue;
    rmrf(path.join(AGY_HOME, 'brain', id));
    rmrf(path.join(AGY_HOME, 'presence', `${id}.lock`));
  }
}
function sweepAgy() {
  const bin = resolveBin('agy');
  if (!bin) return;
  const list = sh(bin.cmd, [...bin.pre, 'conversations', 'list'], { timeout: 60000 }).stdout || '';
  const ids = [];
  for (const line of list.split('\n')) {
    // ID  SIZE  MODIFIED(yyyy-mm-dd HH:MM)  STATUS  TITLE
    const m = line.match(/^([0-9a-f-]{36})\s+\S+\s+\S+\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s+(\S+)\s+(.*)$/);
    if (!m || m[3] !== 'idle' || !m[4].startsWith(PROMPT.slice(0, 30))) continue;
    if (Date.now() - new Date(m[2].replace(' ', 'T')).getTime() > STALE_HOURS * HOUR) ids.push(m[1]);
  }
  deleteAgyConversations(ids);
}

// 删一个 git worktree 副本：先删目录，再在它所属的仓库里 prune 掉登记信息
function removeWorktreeDir(ws) {
  let common = null;
  try {
    const m = fs.readFileSync(path.join(ws, '.git'), 'utf8').match(/^gitdir:\s*(.+)$/m);
    if (m) common = path.resolve(m[1].trim(), '..', '..'); // <仓库>/.git/worktrees/<名> → <仓库>/.git
  } catch { /* 不是 worktree */ }
  rmrf(ws);
  if (common && fs.existsSync(common)) sh('git', [`--git-dir=${common}`, 'worktree', 'prune']);
}

function sweepOld({ agy = false } = {}) {
  fs.mkdirSync(RESULTS, { recursive: true });
  for (const e of fs.readdirSync(ROOT)) {
    const p = path.join(ROOT, e);
    if (!/^(ws|tmp|cfg|obj)-/.test(e) || ageMs(p) < STALE_HOURS * HOUR) continue;
    if (e.startsWith('ws-')) removeWorktreeDir(p); else rmrf(p);
  }
  for (const e of fs.readdirSync(RESULTS)) {
    const p = path.join(RESULTS, e);
    if (ageMs(p) > KEEP_DAYS * DAY) rmrf(p);
  }
  try {
    for (const e of fs.readdirSync(CLAUDE_PROJECTS)) {
      const p = path.join(CLAUDE_PROJECTS, e);
      if (e.startsWith(CLAUDE_WS_PREFIX) && ageMs(p) > STALE_HOURS * HOUR) rmrf(p);
    }
  } catch { /* 没有 claude 配置目录 */ }
  if (agy) sweepAgy();
}

// ---------- 隔离副本 ----------
const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next', 'target', '.claude', '.codex', '.gemini', '.agents', '.cursor', '.idea', '.vs']);
const SECRET_RE = /(^\.env(\..*)?$)|(\.(pem|key|p12|pfx|keystore|jks)$)|(^id_(rsa|ed25519|ecdsa|dsa)$)|(^credentials(\.json)?$)|(^\.npmrc$)|(^\.pypirc$)|(^\.netrc$)|(secrets?\.(json|ya?ml|toml)$)/i;
const isSecret = (f) => SECRET_RE.test(path.basename(f)) && !/\.(example|sample|template)$/i.test(f);

function copyFiltered(src, dst, skipped) {
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink()) { skipped.push(`${src}（符号链接）`); return; }
  if (st.isDirectory()) {
    if (SKIP_DIRS.has(path.basename(src))) { skipped.push(`${src}（目录已排除）`); return; }
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src)) copyFiltered(path.join(src, e), path.join(dst, e), skipped);
    return;
  }
  if (isSecret(src)) { skipped.push(`${src}（疑似凭据）`); return; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

// 建工作区：git 项目用 worktree（HEAD + 当前未提交改动 + 未跟踪文件），否则只复制材料。返回描述对象。
// worktree 和真实仓库共用对象库：副本里 git add 产生的对象会留在真实仓库的 .git 里。
// 所以给副本里的所有 git 操作（包括协作方自己跑的）指定一个临时对象库，读的时候再借用真实仓库的对象库。
function isolatedObjects(repo, id) {
  const r = git(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const common = r.status === 0 ? r.stdout.trim() : path.join(repo, '.git');
  const objDir = path.join(ROOT, `obj-${id}`);
  fs.mkdirSync(path.join(objDir, 'pack'), { recursive: true });
  fs.mkdirSync(path.join(objDir, 'info'), { recursive: true });
  return { objDir, gitEnv: { GIT_OBJECT_DIRECTORY: objDir, GIT_ALTERNATE_OBJECT_DIRECTORIES: path.join(common, 'objects') } };
}

function makeWorkspace(base, materials, tag) {
  const id = `${stamp()}-${tag}-${rand()}`;
  const ws = path.join(ROOT, `ws-${id}`);
  const skipped = [];
  const top = git(base, ['rev-parse', '--show-toplevel']);
  if (top.status === 0) {
    const repo = path.resolve(top.stdout.trim());
    const hasHead = git(repo, ['rev-parse', '--verify', 'HEAD']).status === 0;
    if (hasHead) {
      const add = git(repo, ['worktree', 'add', '--detach', ws, 'HEAD']);
      if (add.status !== 0) die(`建 worktree 失败：${add.stderr.trim()}`, 1);
      const { objDir, gitEnv } = isolatedObjects(repo, id);
      const diff = git(repo, ['diff', 'HEAD', '--binary']);
      if (diff.stdout.trim()) {
        const ap = git(ws, ['apply', '--binary', '--whitespace=nowarn', '-'], { input: diff.stdout, env: { ...process.env, ...gitEnv } });
        if (ap.status !== 0) skipped.push(`未提交改动应用失败：${ap.stderr.trim()}`);
      }
      const untracked = git(repo, ['ls-files', '--others', '--exclude-standard', '-z']).stdout.split('\0').filter(Boolean);
      for (const f of untracked) {
        try { copyFiltered(path.join(repo, f), path.join(ws, f), skipped); } catch (e) { skipped.push(`${f}（${e.message}）`); }
      }
      const rel = path.relative(repo, path.resolve(base)) || '.';
      return { ws, kind: 'worktree', repo, sub: rel, skipped, objDir, gitEnv };
    }
  }
  // 非 git（或空仓库）：只复制材料
  if (!materials.length) die('不是带提交的 git 项目时必须列出材料（文件或目录）', 2);
  fs.mkdirSync(ws, { recursive: true });
  for (const m of materials) {
    const src = path.resolve(base, m);
    if (!fs.existsSync(src)) { skipped.push(`${m}（不存在）`); continue; }
    copyFiltered(src, path.join(ws, path.relative(path.resolve(base), src)), skipped);
  }
  sh('git', ['init', '-q', ws]); // 对象库就在副本自己的 .git 里，随副本一起删
  return { ws, kind: 'copy', repo: null, sub: '.', skipped, objDir: null, gitEnv: {} };
}

// 把当前状态记为基线（暂存区），之后用“工作区 vs 暂存区”的 diff 得到对方的改动
const wsGit = (w, args) => git(w.ws, args, { env: { ...process.env, ...w.gitEnv } });
function stageBaseline(w) {
  wsGit(w, ['add', '-A', '-f', '--', '.']);
}
function changesSinceBaseline(w) {
  wsGit(w, ['add', '-A', '-N', '--', '.']);
  const stat = wsGit(w, ['diff', '--stat']).stdout.trim();
  const patch = wsGit(w, ['diff', '--binary']).stdout;
  return { stat, patch };
}

// 删副本及它在别处留下的东西：worktree 登记、临时对象库、claude 的项目目录
function removeWorkspace(w) {
  if (w.kind === 'worktree') {
    git(w.repo, ['worktree', 'remove', '--force', w.ws]);
    git(w.repo, ['worktree', 'prune']);
  }
  rmrf(w.ws);
  if (w.objDir) rmrf(w.objDir);
  rmrf(path.join(CLAUDE_PROJECTS, claudeSlug(w.ws)));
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

function buildTask(mode, userTask, { materials, sub, readOnly }) {
  const lines = [
    `# cross-check 任务（模式：${mode}）`,
    '',
    '你被另一个 AI agent（主 agent）调用，做交叉验证。主 agent 会逐条核实你的意见，所以请给出能核实的依据，不要空泛表态。',
    readOnly
      ? '**这是只读任务**：只读取文件、给出意见，不要尝试创建、修改、删除任何文件，也不要运行命令。'
      : '**你可以修改当前目录下的文件**，但不要运行会访问网络或影响本目录以外的命令。',
    '当前目录是项目的一份隔离副本；主 agent 看不到你的过程，只看到你的最终回复。',
    '',
    MODE_SPEC[mode],
    '',
  ];
  if (sub && sub !== '.') lines.push(`主 agent 的工作目录对应副本里的 \`${sub.replace(/\\/g, '/')}\`。`, '');
  if (materials.length) lines.push('## 重点材料（相对路径）', ...materials.map((m) => `- \`${m.replace(/\\/g, '/')}\``), '');
  lines.push('## 任务', '', userTask.trim(), '', '---', '最终回复只写结论内容本身，开头不要寒暄或叙述过程。');
  return lines.join('\n');
}

// ---------- 三家的调用 ----------
const CODEX_MODEL_RE = /^model:\s*(\S+)/m;

async function callCodex(w, { readOnly, model, effort, timeoutSec, env }) {
  const bin = resolveBin('codex');
  if (!bin) return { error: '找不到 codex 命令（npm i -g @openai/codex，然后 codex login）' };
  const out = path.join(ROOT, `cfg-codex-${rand()}.txt`);
  const args = ['exec', '-s', readOnly ? 'read-only' : 'workspace-write', '--ephemeral', '--skip-git-repo-check', '--color', 'never', '-C', w.ws, '-o', out];
  if (model) args.push('-m', model);
  if (effort) args.push('-c', `model_reasoning_effort="${effort}"`);
  args.push(PROMPT);
  const r = await runAsync(bin, args, { cwd: w.ws, env, timeoutSec });
  let text = '';
  try { text = fs.readFileSync(out, 'utf8'); } catch { /* 没写出来 */ }
  fs.rmSync(out, { force: true });
  const actual = (`${r.stderr}\n${r.stdout}`.match(CODEX_MODEL_RE) || [])[1] || '';
  return { r, text: text.trim(), actual };
}

// agy：权限规则拦写、命令、联网、MCP；规则管不到的间接工具（子代理、浏览器、搜索等）用工作区钩子拦
const AGY_INDIRECT = [
  'invoke_subagent', 'define_subagent', 'manage_subagents', 'schedule', 'send_message', 'manage_inbox', 'manage_task',
  'generate_image', 'delete_knowledge', 'run_workflow', 'call_mcp_tool', 'read_resource', 'list_resources',
  'search_web', 'read_url_content', 'search_marketplace', 'list_plugin_accounts', 'ask_custom_permission',
  'open_browser_url', 'read_browser_page', 'list_browser_pages', 'click_browser_pixel', 'execute_browser_javascript',
  'capture_browser_.*', 'browser_.*', 'run_command', 'command_status', 'send_command_input', 'notebook_execution',
];
const AGY_WRITE = ['edit_file', 'write_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content', 'sed_file', 'notebook_edit'];

function writeAgyHooks(ws, readOnly) {
  const matcher = (readOnly ? [...AGY_WRITE, ...AGY_INDIRECT] : AGY_INDIRECT).join('|');
  const deny = 'node -e "process.stdout.write(JSON.stringify({decision:\\"deny\\",reason:\\"cross-check: 该工具在本次任务中被禁用\\"}))"';
  const file = path.join(ws, '.agents', 'hooks.json');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* 没有或无效就新建 */ }
  cfg['cross-check-guard'] = { PreToolUse: [{ matcher, hooks: [{ type: 'command', command: deny, timeout: 10 }] }] };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2), 'utf8');
}

async function callAgy(w, { readOnly, model, effort, timeoutSec, env }) {
  const bin = resolveBin('agy');
  if (!bin) return { error: '找不到 agy 命令（安装 Antigravity CLI 后运行 agy 登录）' };
  const settings = path.join(ROOT, `cfg-agy-${rand()}.json`);
  const deny = ['command(*)', 'execute_url(*)', 'mcp(*)'];
  if (readOnly) deny.unshift('write_file(*)');
  fs.writeFileSync(settings, JSON.stringify({ agentMode: '', toolPermission: 'request-review', allowNonWorkspaceAccess: false, permissions: { deny } }), 'utf8');
  const args = ['--settings', settings, '--print-timeout', `${timeoutSec}s`, '--output-format', 'json'];
  if (!readOnly) args.push('--mode', 'accept-edits');
  if (model) args.push('--model', model);
  if (effort) args.push('--effort', effort);
  args.push('-p', PROMPT); // -p 会把紧跟的下一个参数当提示词，必须放最后
  const r = await runAsync(bin, args, { cwd: w.ws, env, timeoutSec: timeoutSec + 60 });
  fs.rmSync(settings, { force: true });
  let res = null;
  try { res = JSON.parse(r.stdout.trim()); } catch { /* 下面按失败处理 */ }
  const convId = (res && res.conversation_id) || '';
  if (res && res.status === 'SUCCESS' && String(res.response || '').trim()) {
    return { r, text: String(res.response).trim(), actual: res.model || '', convId };
  }
  return { r, error: res ? `状态 ${res.status}：${res.error || '没有回复'}` : null, convId };
}

async function callClaude(w, { readOnly, model, effort, timeoutSec, env }) {
  const bin = resolveBin('claude');
  if (!bin) return { error: '找不到 claude 命令（安装 Claude Code 后运行 claude 登录）' };
  const settings = path.join(ROOT, `cfg-claude-${rand()}.json`);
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
  fs.rmSync(settings, { force: true });
  let res = null;
  try { res = JSON.parse(r.stdout.trim()); } catch { /* 下面按失败处理 */ }
  if (res && !res.is_error && String(res.result || '').trim()) {
    return { r, text: String(res.result).trim(), actual: Object.keys(res.modelUsage || {}).join('、') };
  }
  return { r, error: res && res.is_error ? String(res.result || res.subtype || '执行出错') : null };
}

const CALL = { codex: callCodex, agy: callAgy, claude: callClaude };

// ---------- --check ----------
async function check(live) {
  const rows = [];
  for (const a of AGENTS) {
    const bin = resolveBin(a);
    if (!bin) { rows.push(`✗ ${a}：未安装（PATH 上找不到）`); continue; }
    const v = sh(bin.cmd, [...bin.pre, '--version'], { timeout: 30000 });
    let login = '';
    if (a === 'codex') { const s = sh(bin.cmd, [...bin.pre, 'login', 'status'], { timeout: 30000 }); login = s.status === 0 ? (s.stdout || s.stderr).trim() : '未登录：在终端运行 codex login'; }
    if (a === 'claude') { const s = sh(bin.cmd, [...bin.pre, 'auth', 'status'], { timeout: 30000 }); login = /"loggedIn":\s*true/.test(s.stdout) ? '已登录' : '未登录：在终端运行 claude 并登录'; }
    if (a === 'agy') { const s = sh(bin.cmd, [...bin.pre, 'models'], { timeout: 90000 }); login = s.status === 0 && /\t/.test(s.stdout) ? '已登录（能列出模型）' : '可能未登录：在终端运行 agy 并登录'; }
    rows.push(`✓ ${a}：${(v.stdout || v.stderr).trim().split('\n')[0]}；${login}`);
  }
  console.log(rows.join('\n'));
  if (!live) return;
  console.log('\n--live：让每家用默认模型在只读副本里回一句话……');
  sweepOld({ agy: true });
  const results = await Promise.all(AGENTS.filter((a) => resolveBin(a)).map(async (a) => {
    const w = { ws: path.join(ROOT, `ws-${stamp()}-check-${a}-${rand()}`), kind: 'copy', objDir: null, gitEnv: {} };
    fs.mkdirSync(w.ws, { recursive: true });
    fs.writeFileSync(path.join(w.ws, TASK_NAME), '只回复两个字：在线', 'utf8');
    if (a === 'agy') writeAgyHooks(w.ws, true);
    const tmp = path.join(ROOT, `tmp-${rand()}`); fs.mkdirSync(tmp, { recursive: true });
    const out = await CALL[a](w, { readOnly: true, model: DEFAULTS[a].model, effort: DEFAULTS[a].effort, timeoutSec: 300, env: childEnv(tmp, w) });
    removeWorkspace(w); rmrf(tmp);
    if (out.convId) deleteAgyConversations([out.convId]);
    return `${out.text ? '✓' : '✗'} ${a}：${out.text ? `${out.text.slice(0, 40)}（${out.r.secs.toFixed(0)} 秒${out.actual ? `，${out.actual}` : ''}）` : (out.error || tail(out.r))}`;
  }));
  console.log(results.join('\n'));
}

const tail = (r) => (r ? `退出码 ${r.code}${r.timedOut ? '（超时）' : ''}：${`${r.stderr}\n${r.stdout}`.trim().slice(-800)}` : '未运行');

// ---------- 参数 ----------
function parseArgs(argv) {
  const o = { targets: null, self: null, mode: 'review', taskFile: null, base: process.cwd(), model: {}, effort: {}, timeout: 900, keep: false, materials: [], check: false, live: false };
  const perAgent = (store, v) => { const m = v.match(/^(codex|agy|claude)=(.+)$/); if (m) store[m[1]] = m[2]; else store['*'] = v; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { if (i + 1 >= argv.length) die(`${a} 缺少值`); return argv[++i]; };
    if (a === '-h' || a === '--help') { console.log(HELP); process.exit(0); }
    else if (a === '--check') o.check = true;
    else if (a === '--live') o.live = true;
    else if (a === '--self') o.self = next();
    else if (a === '--mode') o.mode = next();
    else if (a === '--write') o.mode = 'exec';
    else if (a === '--task-file') o.taskFile = next();
    else if (a === '--base') o.base = next();
    else if (a === '--model') perAgent(o.model, next());
    else if (a === '--effort') perAgent(o.effort, next());
    else if (a === '--timeout') o.timeout = Number(next());
    else if (a === '--keep') o.keep = true;
    else if (a.startsWith('--')) die(`未知选项 ${a}（看 --help）`);
    else if (!o.targets) o.targets = a;
    else o.materials.push(a);
  }
  return o;
}

// ---------- 主流程 ----------
async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (process.env.CROSS_CHECK_DEPTH) die('你自己就是被 cross-check 调用的一方（CROSS_CHECK_DEPTH 已设置），不能再派发。直接完成任务即可。');
  if (o.check) return check(o.live);
  if (!o.targets) die('缺少目标（codex / agy / claude / others），看 --help');
  if (!AGENTS.includes(o.self)) die('--self 必须是 claude、codex 或 agy 之一');
  if (!MODES.includes(o.mode)) die(`--mode 必须是 ${MODES.join(' / ')} 之一`);
  if (!o.taskFile || !fs.existsSync(o.taskFile)) die('--task-file 缺失或文件不存在');
  if (!(o.timeout > 0)) die('--timeout 必须是正数');
  let targets = o.targets.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    .flatMap((t) => (t === 'others' ? AGENTS.filter((a) => a !== o.self) : [t === 'gemini' || t === 'antigravity' ? 'agy' : t]));
  targets = [...new Set(targets)];
  for (const t of targets) if (!AGENTS.includes(t)) die(`未知目标 ${t}`);
  if (targets.includes(o.self)) die(`不能派给自己（${o.self}）。要换一家就改目标`);

  const readOnly = o.mode !== 'exec';
  const userTask = fs.readFileSync(o.taskFile, 'utf8');
  sweepOld({ agy: targets.includes('agy') });

  // 顺序建工作区（并发 git worktree add 会抢锁），再并行运行
  const jobs = targets.map((agent) => {
    const w = makeWorkspace(o.base, o.materials, agent);
    fs.writeFileSync(path.join(w.ws, TASK_NAME), buildTask(o.mode, userTask, { materials: o.materials, sub: w.sub, readOnly }), 'utf8');
    if (agent === 'agy') writeAgyHooks(w.ws, readOnly);
    stageBaseline(w);
    const tmp = path.join(ROOT, `tmp-${rand()}`);
    fs.mkdirSync(tmp, { recursive: true });
    return { agent, w, tmp };
  });

  const agyConvs = [];
  const cleanup = () => {
    for (const j of jobs) { if (!o.keep) try { removeWorkspace(j.w); } catch { /* 下次启动兜底 */ } rmrf(j.tmp); }
    deleteAgyConversations(agyConvs.splice(0));
  };
  process.on('SIGINT', () => { cleanup(); process.exit(130); });
  process.on('SIGTERM', () => { cleanup(); process.exit(143); });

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
      if (out.convId) agyConvs.push(out.convId);
      return out;
    };
    let res = await call();
    const failText = `${res.error || ''}\n${res.r ? `${res.r.stderr}\n${res.r.stdout}` : ''}`;
    if (!res.text && !userModel && model && MODEL_UNAVAILABLE.test(failText)) {
      fellBack = model;
      model = '';
      if (!userEffort) effort = '';
      res = await call();
    }
    const ch = changesSinceBaseline(w);
    return { agent, w, model, effort, fellBack, res, ch };
  }));

  let exit = 0;
  const report = [];
  for (const { agent, w, model, effort, fellBack, res, ch } of outcomes) {
    const base = path.join(RESULTS, `${stamp()}-${agent}-${o.mode}-${rand()}`);
    const ok = Boolean(res.text);
    const warn = [];
    let patchFile = '';
    if (ch.patch.trim()) {
      patchFile = `${base}.patch`;
      fs.writeFileSync(patchFile, ch.patch, 'utf8');
      if (readOnly) { warn.push(`只读模式下副本被改动（改动已存为 ${patchFile}，真实项目未受影响）：\n${ch.stat}`); exit = Math.max(exit, 3); }
    } else if (!readOnly && ok) warn.push('可写模式但没有产生任何改动');
    if (fellBack) warn.push(`默认模型 ${fellBack} 不可用，已改用 ${agent} 自己的默认模型重跑`);
    if (w.skipped.length) warn.push(`未带入副本：${w.skipped.slice(0, 20).join('；')}${w.skipped.length > 20 ? ` 等 ${w.skipped.length} 项` : ''}`);
    if (!ok) exit = Math.max(exit, 1);
    const secs = res.r ? res.r.secs.toFixed(0) : '0';
    const modelLine = `请求 ${model || `${agent} 自身默认`}${effort ? ` / ${effort}` : ''}，实际 ${res.actual || '未确认'}`;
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
  cleanup();
  console.log(report.join('\n'));
  process.exitCode = exit;
}

main().catch((e) => { console.error(`cross-check: ${e.stack || e.message}`); process.exit(1); });
