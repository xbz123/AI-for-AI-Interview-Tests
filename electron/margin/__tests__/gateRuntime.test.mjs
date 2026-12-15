import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { TASKKILL_TIMEOUT_MS, blockedBy, createOut, killTree, preflight, redactHome, resolveOut } from '../../../scripts/margin/gate-runtime.mjs';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));

// A stand-in child: never a real process, so nothing is killed or started.
const fakeChild = (pid) => Object.assign(new EventEmitter(), { pid, exitCode: null, signalCode: null, stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });

test('killTree ends the tree by the child pid only: taskkill /T /F on Windows, descendants and the group on POSIX', () => {
  const calls = [];
  const run = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { stdout: '' }; };
  killTree(fakeChild(4321), { platform: 'win32', run, graceMs: 60_000 });
  assert.deepEqual(calls.map((c) => [c.cmd, c.args]), [['taskkill', ['/pid', '4321', '/T', '/F']]]);
  assert.equal(calls[0].opts.timeout, TASKKILL_TIMEOUT_MS);
  assert.equal(calls[0].opts.windowsHide, true);
  assert.equal(calls[0].opts.shell, undefined, 'no shell');

  calls.length = 0;
  for (const pid of [undefined, 0, -1, '4321', 1.5]) killTree(fakeChild(pid), { platform: 'win32', run, graceMs: 60_000 });
  assert.deepEqual(calls, [], 'no pid from the child, nothing killed');

  const killed = [];
  const ps = { stdout: ' 100 1\n 200 100\n 300 200\n 400 1\n' };
  killTree(fakeChild(100), { platform: 'darwin', run: () => ps, kill: (pid, sig) => killed.push([pid, sig]), graceMs: 60_000 });
  assert.deepEqual(killed, [[100, 'SIGKILL'], [200, 'SIGKILL'], [300, 'SIGKILL'], [-100, 'SIGKILL']], 'child, its descendants, then its group; never pid 400');
});

test('killTree ends the wait when a killed child keeps its pipes open past the grace', async () => {
  const child = fakeChild(555);
  const closed = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })));
  killTree(child, { platform: 'win32', run: () => ({}), graceMs: 20 });
  assert.deepEqual(await closed, { code: null, signal: 'SIGKILL' });
  assert.equal(child.killUnconfirmed, true, 'no exit seen: the process may still run, so it cannot pass');
  for (const s of ['stdin', 'stdout', 'stderr']) assert.equal(child[s].destroyed, true, s);

  // Exited, but a grandchild kept the pipes open: they are closed, the exit is confirmed.
  const exited = Object.assign(fakeChild(557), { exitCode: 0 });
  killTree(exited, { platform: 'win32', run: () => ({}), graceMs: 20 });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(exited.stdout.destroyed, true);
  assert.equal(exited.killUnconfirmed, undefined);

  const early = fakeChild(556);
  let closes = 0;
  early.on('close', () => { closes++; });
  killTree(early, { platform: 'win32', run: () => ({}), graceMs: 20 });
  early.emit('close', 0, null);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(closes, 1, 'a child that closed in time is left alone');
  assert.equal(early.stdout.destroyed, false);
  assert.equal(early.killUnconfirmed, undefined);

  const gates = fs.readFileSync(path.join(REPO, 'scripts/margin/run-gates.mjs'), 'utf8');
  assert.match(gates, /const exitOk = !r\.killUnconfirmed && /, 'runTestFiles never passes an unconfirmed kill');
  assert.match(gates, /f\.finished && !f\.killUnconfirmed && /);
});

test('blockedBy: a failed build blocks only its dependants selected in the same run', () => {
  const ran = (entries) => new Map(entries);
  assert.match(blockedBy('build-electron', ran([['clean-dist', false]])), /clean-dist/);
  for (const id of ['tests', 'regression', 'storage', 'practice-demo', 'startup', 'outbound-renderer']) {
    assert.match(blockedBy(id, ran([['clean-dist', true], ['build-electron', false]])), /build-electron/, id);
  }
  for (const id of ['regression', 'storage', 'practice-demo', 'startup', 'outbound-renderer']) {
    assert.match(blockedBy(id, ran([['build-electron', true], ['vite-build', false]])), /vite-build/, id);
  }
  assert.equal(blockedBy('tests', ran([['build-electron', true], ['vite-build', false]])), null, 'tests do not need the renderer');
  // A blocked upstream (recorded as not passed) blocks in turn.
  assert.match(blockedBy('tests', ran([['clean-dist', false], ['build-electron', false]])), /build-electron/);
  for (const id of ['vite-build', 'tsc-renderer', 'tsc-electron', 'retired', 'preload-contract', 'ipc-channels', 'guard-selftest', 'diff-check']) {
    assert.equal(blockedBy(id, ran([['clean-dist', false], ['build-electron', false], ['vite-build', false]])), null, `${id} is independent`);
  }
  assert.equal(blockedBy('tests', ran([])), null, '--only tests: an unselected build blocks nothing');
  assert.equal(blockedBy('startup', ran([['build-electron', true], ['vite-build', true]])), null);
});

test('resolveOut: default .margin-cache run directory, ticket evidence only for full new runs, other --out unchanged', () => {
  const repo = path.resolve('/repo');
  const now = new Date('2026-12-14T03:04:05.678Z');
  const cache = { out: path.join(repo, '.margin-cache', 'gates', '20261214T030405Z-77'), underEvidence: false };
  assert.deepEqual(resolveOut(repo, [], { now, pid: 77 }), cache);
  assert.deepEqual(resolveOut(repo, ['--only', 'tests'], { now, pid: 77 }), cache);
  const none = () => false;
  assert.deepEqual(resolveOut(repo, ['--out', 'docs/margin/evidence/REF-09c'], { exists: none }), { out: path.join(repo, 'docs/margin/evidence/REF-09c'), underEvidence: true });
  assert.throws(() => resolveOut(repo, ['--out', 'docs/margin/evidence/REF-09c', '--only', 'tests'], { exists: none }), /must run every step/);
  assert.throws(() => resolveOut(repo, ['--skip', 'regression', '--out', 'docs/margin/evidence/X'], { exists: none }), /must run every step/);
  assert.throws(() => resolveOut(repo, ['--out', 'docs/margin/evidence/..foo', '--only', 'tests'], { exists: none }), /must run every step/, '..foo is a name inside evidence');
  assert.throws(() => resolveOut(repo, ['--out', 'docs/margin/evidence/AG-73'], { exists: () => true }), /already exists/);
  assert.throws(() => resolveOut(repo, ['--out', 'docs/margin/evidence'], { exists: () => true }), /already exists/);
  for (const platform of ['win32', 'darwin']) {
    assert.throws(() => resolveOut(repo, ['--out', 'Docs/Margin/EVIDENCE/x', '--only', 'tests'], { exists: none, platform }), /must run every step/, platform);
  }
  if (path.sep === '/') { // Windows path arithmetic ignores case whatever the platform option
    assert.equal(resolveOut(repo, ['--out', 'Docs/Margin/EVIDENCE/x', '--only', 'tests'], { exists: none, platform: 'linux' }).underEvidence, false, 'case matters on Linux');
  }
  // CI destinations keep their old behaviour, with or without --only, existing or not.
  assert.deepEqual(resolveOut(repo, ['--out', 'ci-evidence'], { exists: () => true }), { out: path.join(repo, 'ci-evidence'), underEvidence: false });
  const temp = path.resolve('/runner-temp/windows-compile/gates');
  assert.equal(resolveOut(repo, ['--only', 'tests', '--out', temp], { exists: () => true }).out, temp);
  assert.equal(resolveOut(repo, ['--out', 'docs/margin/evidence-other', '--only', 'tests'], { exists: none }).underEvidence, false);
  assert.equal(resolveOut(repo, ['--out', 'docs/margin/..evidence', '--only', 'tests'], { exists: none }).underEvidence, false);
  assert.throws(() => resolveOut(repo, ['--out']), /needs a directory/);
});

test('resolveOut follows a link into docs/margin/evidence; createOut makes ticket evidence once, non-recursively', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-out-'));
  try {
    const evidence = path.join(repo, 'docs', 'margin', 'evidence');
    fs.mkdirSync(evidence, { recursive: true });
    // A junction needs no privilege on Windows; elsewhere the type is ignored.
    fs.symlinkSync(evidence, path.join(repo, 'alias'), 'junction');
    assert.throws(() => resolveOut(repo, ['--out', 'alias/NEW', '--only', 'tests'], { exists: () => false, platform: 'linux' }), /must run every step/,
      'a link into evidence counts as evidence');
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-create-'));
  try {
    const target = { out: path.join(root, 'docs', 'margin', 'evidence', 'T-1'), underEvidence: true };
    createOut(target);
    assert.ok(fs.statSync(target.out).isDirectory(), 'parent created, then the directory');
    fs.writeFileSync(path.join(target.out, 'summary.json'), '{}');
    assert.throws(() => createOut(target), /already exists; evidence directories are never overwritten/, 'a second run (lost race) fails');
    assert.equal(fs.readFileSync(path.join(target.out, 'summary.json'), 'utf8'), '{}', 'first run untouched');
    const cache = { out: path.join(root, '.margin-cache', 'gates', 'x'), underEvidence: false };
    createOut(cache);
    createOut(cache);
    assert.ok(fs.statSync(cache.out).isDirectory(), 'other targets keep recursive mkdir');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('the real runner refuses ticket evidence with --only or into an existing directory, writing nothing', () => {
  const fresh = path.join(REPO, 'docs', 'margin', 'evidence', `gate-runtime-test-${process.pid}-${Date.now()}`);
  const existing = fs.readdirSync(path.join(REPO, 'docs', 'margin', 'evidence')).find((d) => fs.statSync(path.join(REPO, 'docs', 'margin', 'evidence', d)).isDirectory());
  assert.ok(existing, 'some historical evidence directory exists');
  const existingDir = path.join(REPO, 'docs', 'margin', 'evidence', existing);
  const before = fs.readdirSync(existingDir).sort();
  for (const [args, message] of [
    [['--out', fresh, '--only', 'diff-check'], /must run every step/],
    [['--out', existingDir], /already exists/],
  ]) {
    const res = spawnSync(process.execPath, ['scripts/margin/run-gates.mjs', ...args], { cwd: REPO, encoding: 'utf8', timeout: 30_000 });
    assert.equal(res.status, 2, `${args.join(' ')}: ${res.stderr}`);
    assert.match(res.stderr, message);
    assert.doesNotMatch(res.stdout, /\[gates\] \S+ \.\.\./, 'no step started');
  }
  assert.equal(fs.existsSync(fresh), false, 'no evidence directory written');
  assert.deepEqual(fs.readdirSync(existingDir).sort(), before, 'historical evidence untouched');
});

test('preflight: missing Electron binary stops runs that need it; native and symlink diagnostics are notes only', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-preflight-'));
  try {
    assert.deepEqual(preflight(repo, ['tsc-renderer', 'diff-check'], { platform: 'linux' }), { errors: [], notes: [] }, 'unrelated steps check nothing');
    for (const id of ['tests', 'startup']) {
      const { errors } = preflight(repo, [id], { platform: 'linux' });
      assert.equal(errors.length, 1, id);
      assert.match(errors[0], /Electron binary missing.*install\.js/);
    }
    fs.mkdirSync(path.join(repo, 'node_modules/electron/dist'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'node_modules/electron/path.txt'), 'electron.exe');
    assert.equal(preflight(repo, ['tests'], { platform: 'linux' }).errors.length, 1, 'path.txt without its binary');
    fs.writeFileSync(path.join(repo, 'node_modules/electron/dist/electron.exe'), '');
    assert.deepEqual(preflight(repo, ['tests'], { platform: 'linux' }), { errors: [], notes: [] });

    fs.mkdirSync(path.join(repo, 'native-module'));
    const native = preflight(repo, ['guard-selftest'], { platform: 'win32', arch: 'x64' });
    assert.deepEqual(native.errors, []);
    assert.match(native.notes.join('\n'), /guard-selftest: no native-module\/index\.win32-x64\*\.node/);
    fs.writeFileSync(path.join(repo, 'native-module/index.win32-x64-msvc.node'), '');
    assert.deepEqual(preflight(repo, ['guard-selftest'], { platform: 'win32', arch: 'x64' }).notes, []);

    // The symlink probe runs on Windows for tests only, leaves nothing behind, and at most
    // adds a note (EPERM without Developer Mode), never an error.
    const probeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-probe-'));
    try {
      const res = preflight(repo, ['tests'], { platform: 'win32', tmpdir: probeRoot });
      assert.deepEqual(res.errors, []);
      for (const note of res.notes) assert.match(note, /EPERM.*Developer Mode/);
      assert.deepEqual(fs.readdirSync(probeRoot), [], 'probe directory removed');
    } finally { fs.rmSync(probeRoot, { recursive: true, force: true }); }
  } finally { fs.rmSync(repo, { recursive: true, force: true }); }
});

test('redactHome replaces the home directory in every spelling and leaves look-alikes alone', () => {
  const win = { home: 'C:\\Users\\user', platform: 'win32' };
  assert.equal(redactHome('at C:\\Users\\user\\x and c:/users/user/y and "C:\\\\Users\\\\user"', win), 'at ~\\x and ~/y and "~"');
  assert.equal(redactHome('C:\\Users\\162889\\x', win), 'C:\\Users\\162889\\x', 'a longer name is not the home');
  const posix = { home: '/Users/user', platform: 'darwin' };
  assert.equal(redactHome('/Users/user/a /users/mac/b /Users/mac2', posix), '~/a /users/mac/b /Users/mac2', 'case matters off Windows');
});
