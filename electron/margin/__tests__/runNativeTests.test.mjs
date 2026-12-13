import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runNativeTests, checkCargoArgs, foreignCargoConfigs, realCargoHome, realRustupHome, NATIVE_MODULE } from '../../../scripts/margin/isolation/run-native-tests.mjs';

// run-native-tests.mjs starts cargo in the isolated environment (PLAN R6, REF-09b). A
// fake "cargo" (this Node script) reports what the child process sees; its exit code is
// injected through the test-only environment, not through the cargo arguments.
const FAKE_CARGO = `
const fs = require('fs');
const path = require('path');
const env = process.env;
const cargoHome = env.CARGO_HOME;
const listing = fs.readdirSync(cargoHome);
const registryFile = fs.existsSync(path.join(cargoHome, 'registry', 'cache', 'crate.txt'));
process.stdout.write(JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env, listing, registryFile }));
process.exit(Number(env.FAKE_CARGO_EXIT || 0));
`;
const ARGS = ['test', '--frozen', '--lib'];

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'native-tests-'));
  const script = path.join(root, 'fake-cargo.cjs');
  fs.writeFileSync(script, FAKE_CARGO);
  // A "real" CARGO_HOME with personal files next to the dependency caches.
  const cargoHome = path.join(root, 'real-cargo');
  fs.mkdirSync(path.join(cargoHome, 'registry', 'cache'), { recursive: true });
  fs.mkdirSync(path.join(cargoHome, 'git', 'db'), { recursive: true });
  fs.mkdirSync(path.join(cargoHome, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(cargoHome, 'registry', 'cache', 'crate.txt'), 'cached crate');
  for (const name of ['credentials.toml', 'credentials', 'config.toml', 'config', 'env']) fs.writeFileSync(path.join(cargoHome, name), 'token = "secret"\n');
  const rustupHome = path.join(root, 'real-rustup');
  fs.mkdirSync(rustupHome);
  // native-module with its own allowed .cargo/config.toml.
  const cwd = path.join(root, 'repo', 'native-module');
  fs.mkdirSync(path.join(cwd, '.cargo'), { recursive: true });
  const allowedConfig = path.join(cwd, '.cargo', 'config.toml');
  fs.writeFileSync(allowedConfig, '[target.x]\n');
  return { root, script, cargoHome, rustupHome, cwd, allowedConfig };
}

function run(f, { args = ARGS, exit, ...more } = {}) {
  const res = runNativeTests({ args, cargo: process.execPath, cargoArgs: [f.script], cwd: f.cwd, allowedConfig: f.allowedConfig, cargoHome: f.cargoHome, rustupHome: f.rustupHome,
    stdio: 'pipe', testEnv: exit === undefined ? {} : { FAKE_CARGO_EXIT: String(exit) }, ...more });
  return { ...res, seen: res.stdout ? JSON.parse(res.stdout) : null };
}

const cacheLinks = (home) => fs.readdirSync(home).filter((n) => !n.startsWith('.'));

test('cargo sees a sandbox HOME, a sandbox CARGO_HOME with only the registry cache, the real RUSTUP_HOME and no secrets', (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const names = ['OPENAI_API_KEY', 'GITHUB_TOKEN', 'CARGO_REGISTRY_TOKEN', 'CARGO_TARGET_DIR', 'CARGO_BUILD_RUSTC_WRAPPER', 'RUSTUP_TOOLCHAIN'];
  const saved = Object.fromEntries(names.map((k) => [k, process.env[k]]));
  t.after(() => { for (const k of names) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
  Object.assign(process.env, { OPENAI_API_KEY: 'sk-test', GITHUB_TOKEN: 'ghp-test', CARGO_REGISTRY_TOKEN: 'cio-test', CARGO_TARGET_DIR: f.root, CARGO_BUILD_RUSTC_WRAPPER: 'x', RUSTUP_TOOLCHAIN: 'nightly' });

  const { status, seen, sandbox, cargoHome } = run(f);
  assert.equal(status, 0);
  // realpath on both sides: macOS reports /var/... temp paths as /private/var/....
  // Windows profile variables may name directories nobody created yet.
  const real = (p) => (fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(p));
  const inside = (p) => { const rel = path.relative(real(sandbox.root), real(p)); return !rel.startsWith('..') && !path.isAbsolute(rel); };
  assert.deepEqual(seen.args, ARGS);
  assert.equal(real(seen.cwd), real(f.cwd));
  assert.equal(real(seen.env.HOME), real(sandbox.home));
  if (process.platform === 'win32') {
    for (const k of ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP']) assert.ok(inside(seen.env[k]), `${k} is in the sandbox: ${seen.env[k]}`);
  }
  // The synthetic Margin data directories exist in the sandbox home.
  assert.ok(fs.existsSync(path.join(sandbox.home, 'Library/Application Support/Margin/identity-sentinel')));

  assert.ok(inside(seen.env.CARGO_HOME), `CARGO_HOME is in the sandbox: ${seen.env.CARGO_HOME}`);
  assert.equal(real(seen.env.CARGO_HOME), real(cargoHome));
  assert.deepEqual(seen.listing.filter((n) => !n.startsWith('.')), ['registry'], 'only registry/ is linked, not git/, bin/ or files');
  assert.ok(!seen.listing.some((n) => /^(credentials|config|env)(\.toml)?$/i.test(n)), `no cargo credentials or config: ${seen.listing}`);
  assert.equal(seen.registryFile, true, 'the dependency cache is reachable');
  assert.equal(seen.env.RUSTUP_HOME, f.rustupHome);
  assert.equal(seen.env.RUSTUP_AUTO_INSTALL, '0');

  for (const k of names) assert.equal(seen.env[k], undefined, `${k} is not passed`);
  assert.equal(seen.env.FAKE_CARGO_EXIT, undefined);

  // After the run the link is gone and the real caches are untouched.
  assert.deepEqual(cacheLinks(cargoHome), []);
  assert.equal(fs.readFileSync(path.join(f.cargoHome, 'registry', 'cache', 'crate.txt'), 'utf8'), 'cached crate');
  assert.ok(fs.existsSync(path.join(f.cargoHome, 'credentials.toml')));
});

test('the exit code of cargo is passed on, cargo failing to start fails, and the link is removed in every case', (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  for (const code of [101, 3]) {
    const res = run(f, { exit: code });
    assert.equal(res.status, code);
    assert.deepEqual(res.seen.args, ARGS, 'the exit code does not travel in the cargo arguments');
    assert.deepEqual(cacheLinks(res.cargoHome), [], `link removed after exit ${code}`);
  }
  const missing = runNativeTests({ args: ARGS, cargo: path.join(f.root, 'no-such-cargo'), cwd: f.cwd, allowedConfig: f.allowedConfig, cargoHome: f.cargoHome, rustupHome: f.rustupHome, stdio: 'pipe' });
  assert.notEqual(missing.status, 0);
  assert.deepEqual(cacheLinks(missing.cargoHome), []);

  // Setup failing after the link was made still removes it, and the real cache stays.
  let home;
  assert.throws(() => run(f, { onLinked: (h) => { home = h; assert.deepEqual(cacheLinks(h), ['registry']); throw new Error('injected setup failure'); } }), /injected setup failure/);
  assert.deepEqual(cacheLinks(home), []);
  assert.ok(fs.existsSync(path.join(f.cargoHome, 'registry', 'cache', 'crate.txt')));

  // A missing real cache is not an error: the sandbox CARGO_HOME is just empty.
  fs.rmSync(path.join(f.cargoHome, 'registry'), { recursive: true });
  assert.deepEqual(run(f).seen.listing.filter((n) => !n.startsWith('.')), []);
});

test('only "test --frozen --lib" with an optional absolute --target-dir is accepted', () => {
  const dir = path.resolve(os.tmpdir(), 'target');
  for (const ok of [ARGS, [...ARGS, '--target-dir', dir]]) assert.doesNotThrow(() => checkCargoArgs(ok), ok.join(' '));
  const refused = [
    ['build', '--frozen', '--lib'],
    ['test', '--locked', '--lib'],
    ['test', '--lib'],
    ['test', '--frozen'],
    ['test', '--lib', '--', '--frozen'],
    ['test', '--lib', '--frozen'],
    [...ARGS, '--'],
    [...ARGS, '--', '--ignored'],
    [...ARGS, '--config', './x.toml'],
    [...ARGS, '--config=net.offline=false'],
    ['test', '--frozen', '--manifest-path', '../x/Cargo.toml'],
    [...ARGS, '--manifest-path', '../x/Cargo.toml'],
    [...ARGS, 'microphone'],
    [...ARGS, '--target-dir'],
    [...ARGS, '--target-dir', 'relative/target'],
    [...ARGS, '--target-dir', '--config'],
    [...ARGS, '--target-dir', dir, '--offline'],
    [...ARGS, '--target-dir=' + dir],
    [],
  ];
  for (const args of refused) assert.throws(() => checkCargoArgs(args), /only "cargo test --frozen --lib/, args.join(' '));
  assert.equal(realCargoHome({ CARGO_HOME: '/c' }), '/c');
  assert.equal(realRustupHome({ RUSTUP_HOME: '/r' }), '/r');
  assert.equal(realCargoHome({}), path.join(os.homedir(), '.cargo'));
  assert.equal(realRustupHome({}), path.join(os.homedir(), '.rustup'));
  assert.equal(NATIVE_MODULE.endsWith(`${path.sep}native-module`), true);
});

test('a Cargo config in an ancestor directory refuses the run before cargo starts', (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  assert.deepEqual(foreignCargoConfigs(f.cwd, f.allowedConfig).filter((p) => p.startsWith(f.root)), []);
  for (const [dir, name] of [[path.join(f.root, 'repo'), 'config.toml'], [f.root, 'config'], [f.cwd, 'config']]) {
    const file = path.join(dir, '.cargo', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '[net]\noffline = false\n');
    assert.ok(foreignCargoConfigs(f.cwd, f.allowedConfig).includes(file), file);
    let started = false;
    assert.throws(() => run(f, { onLinked: () => { started = true; } }), (error) => error.message.includes(file) && /outside native-module/.test(error.message));
    assert.equal(started, false, 'no sandbox or link is set up');
    fs.rmSync(file);
  }
  // The allowed native-module config alone passes.
  assert.equal(run(f).status, 0);
});
