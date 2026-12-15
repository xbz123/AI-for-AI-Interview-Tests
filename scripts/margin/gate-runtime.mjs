// Process, dependency and output helpers for run-gates.mjs (REF-09c). Nothing runs on
// import: every export is a function or a constant, so tests can load this module
// without starting, killing or writing anything.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// How long taskkill may take, and how long a killed child gets to close its stdio
// before the pipes are destroyed (a grandchild can hold them open after the kill).
export const TASKKILL_TIMEOUT_MS = 5_000;
export const CLOSE_GRACE_MS = 5_000;

// Every live descendant of `root` (children, grandchildren, ...), read from ps. Playwright
// starts Electron detached, in a process group of its own, so killing the step's group
// alone does not reach the app; walking the parent links does.
export function descendants(root, run = spawnSync) {
  const ps = run('ps', ['-A', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8' });
  const children = new Map();
  for (const line of (ps.stdout ?? '').split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (!pid) continue;
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push(pid);
  }
  const found = [];
  for (let queue = [root]; queue.length;) for (const pid of children.get(queue.shift()) ?? []) { found.push(pid); queue.push(pid); }
  return found;
}

// Ends the process tree of a child started by run-gates.mjs. Windows: taskkill /T /F on
// the child's own pid (the child is not detached there, so it has no group of its own).
// POSIX: every descendant, the child, and its process group (the child is detached).
// The pid comes only from `child.pid`; a missing or non-integer pid kills nothing. If
// 'close' has not fired CLOSE_GRACE_MS later, the stdio pipes are destroyed and, when the
// child still reports no exit, 'close' is emitted so the caller's wait always ends and
// `child.killUnconfirmed` is set: the process may still be alive, so it must not pass.
export function killTree(child, { platform = process.platform, run = spawnSync, kill = process.kill, graceMs = CLOSE_GRACE_MS } = {}) {
  const pid = child?.pid;
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (platform === 'win32') {
    run('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: TASKKILL_TIMEOUT_MS });
  } else {
    // Collect before killing: once a parent dies its children are re-parented and lost.
    const tree = descendants(pid, run);
    for (const p of [pid, ...tree]) { try { kill(p, 'SIGKILL'); } catch { /* already gone */ } }
    try { kill(-pid, 'SIGKILL'); } catch { /* already gone */ }
  }
  let closed = false;
  child.once('close', () => { closed = true; });
  const timer = setTimeout(() => {
    if (closed) return;
    child.stdin?.destroy();
    child.stdout?.destroy();
    child.stderr?.destroy();
    setImmediate(() => {
      if (closed || child.exitCode != null || child.signalCode != null) return;
      child.killUnconfirmed = true;
      child.emit('close', null, 'SIGKILL');
    });
  }, graceMs);
  timer.unref?.();
}

// Upstream steps whose failure in this run blocks a step. Only steps selected in the
// same run count, so `--only tests` still runs against an existing dist-electron.
const ELECTRON_SUITES = ['regression', 'storage', 'practice-demo', 'startup', 'outbound-renderer'];
export const BLOCKED_BY = Object.freeze({
  'build-electron': ['clean-dist'],
  tests: ['build-electron'],
  ...Object.fromEntries(ELECTRON_SUITES.map((id) => [id, ['build-electron', 'vite-build']])),
});

// Why `id` is blocked, or null. `outcomes` maps each step already run (or blocked) in
// this run to true when it passed; a step absent from it was not selected.
export function blockedBy(id, outcomes) {
  const upstream = (BLOCKED_BY[id] ?? []).find((up) => outcomes.has(up) && outcomes.get(up) !== true);
  return upstream ? `blocked: ${upstream} did not pass in this run` : null;
}

// `p` with its nearest existing ancestor replaced by that ancestor's real path, so a
// symlink (or junction) into docs/margin/evidence counts as inside it. A path with no
// existing part stays as written.
function realish(p) {
  let base = p;
  while (!fs.existsSync(base) && path.dirname(base) !== base) base = path.dirname(base);
  if (!fs.existsSync(base)) return p;
  return path.join(fs.realpathSync.native(base), path.relative(base, p));
}

// The evidence directory for this run, as { out, underEvidence }. Without --out it is a
// fresh .margin-cache/gates/<UTC timestamp>-<pid>. An --out under docs/margin/evidence/
// (after symlinks, and ignoring case on Windows and macOS) is a ticket's final evidence:
// it must run every step (no --only or --skip) and must not exist yet. Throws (the runner
// exits 2 before writing anything) when either is broken; createOut makes the directory.
export function resolveOut(repo, argv, { now = new Date(), pid = process.pid, exists = fs.existsSync, platform = process.platform } = {}) {
  const i = argv.indexOf('--out');
  const given = i >= 0 ? argv[i + 1] : undefined;
  if (i >= 0 && (given === undefined || given.startsWith('--'))) throw new Error('--out needs a directory');
  if (given === undefined) {
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    return { out: path.join(repo, '.margin-cache', 'gates', `${stamp}-${pid}`), underEvidence: false };
  }
  const out = path.resolve(repo, given);
  const fold = (p) => (platform === 'win32' || platform === 'darwin' ? realish(p).toLowerCase() : realish(p));
  const rel = path.relative(fold(path.join(repo, 'docs', 'margin', 'evidence')), fold(out));
  const underEvidence = rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
  if (underEvidence) {
    if (argv.includes('--only') || argv.includes('--skip')) {
      throw new Error(`--out ${given}: ticket evidence under docs/margin/evidence/ must run every step; drop --only/--skip or write to .margin-cache/`);
    }
    if (exists(out)) throw new Error(`--out ${given} already exists; evidence directories are never overwritten`);
  }
  return { out, underEvidence };
}

// Creates the evidence directory. Ticket evidence is created with a single non-recursive
// mkdir, so a run that lost a race to another one fails (EEXIST) instead of sharing or
// overwriting its directory.
export function createOut({ out, underEvidence }) {
  if (!underEvidence) { fs.mkdirSync(out, { recursive: true }); return; }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try { fs.mkdirSync(out); } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`${out} already exists; evidence directories are never overwritten`);
    throw error;
  }
}

// Replaces the current user's home directory with `~` in text a gate writes to disk, so
// committed evidence logs carry no local account name. Matches the plain, forward-slash
// and JSON-escaped (doubled backslash) spellings, ignoring case on Windows.
export function redactHome(text, { home = os.homedir(), platform = process.platform } = {}) {
  if (!home || home === path.parse(home).root) return text;
  const forms = new Set([home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\')]);
  const pattern = [...forms].map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.replace(new RegExp(`(?:${pattern})(?![A-Za-z0-9_-])`, platform === 'win32' ? 'gi' : 'g'), '~');
}

// Checks run before any step, for the selected steps only. `errors` stop the run (exit 2);
// `notes` are one-line diagnostics that change no result.
export function preflight(repo, selected, { platform = process.platform, arch = process.arch, tmpdir = os.tmpdir() } = {}) {
  const errors = [];
  const notes = [];
  if (selected.some((id) => id === 'tests' || ELECTRON_SUITES.includes(id))) {
    const pathTxt = path.join(repo, 'node_modules', 'electron', 'path.txt');
    const rel = fs.existsSync(pathTxt) ? fs.readFileSync(pathTxt, 'utf8').trim() : '';
    if (!rel || !fs.existsSync(path.join(repo, 'node_modules', 'electron', 'dist', rel))) {
      errors.push('Electron binary missing (node_modules/electron/path.txt or its dist binary); '
        + 'run `node node_modules/electron/install.js` (or `npm run setup:native`) first, as the isolation guard blocks its download during tests');
    }
  }
  if (selected.includes('guard-selftest')) {
    const dir = path.join(repo, 'native-module');
    const prefix = `index.${platform}-`;
    const found = fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.startsWith(prefix) && f.endsWith('.node')
      && (f.includes(`-${arch}`) || f.includes('-universal')));
    if (!found) notes.push(`guard-selftest: no native-module/${prefix}${arch}*.node; native-exports will fail until \`npm run setup:native\` builds it`);
  }
  if (platform === 'win32' && selected.includes('tests')) {
    const dir = fs.mkdtempSync(path.join(tmpdir, 'margin-gates-symlink-'));
    try {
      fs.writeFileSync(path.join(dir, 'target'), '');
      fs.symlinkSync(path.join(dir, 'target'), path.join(dir, 'link'), 'file');
    } catch (error) {
      if (error.code === 'EPERM') notes.push('tests: this Windows account cannot create symlinks (EPERM); the symlink safety tests will fail until Developer Mode is on');
      else throw error;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  return { errors, notes };
}
