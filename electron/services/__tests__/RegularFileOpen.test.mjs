// B-04: Local Context and SKILL.md imports accept only regular files, also on
// Windows where fs.constants.O_NOFOLLOW does not exist. These cases replace fs
// in the built modules, so they run without permission to create symlinks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../dist-electron/electron/services');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'b04-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const SKILL = '---\nname: concise\ndescription: Short answers\n---\nUse SKILL_MARKER.';
const LOCAL_LINK = 'Select a regular text file, not a directory or link.';
const SKILL_LINK = 'Select a regular UTF-8 SKILL.md file up to 32 KiB.';

// fs replacement: real fs plus recorded calls and optional overrides.
function fakeFs({ lstat, fstat, constants } = {}) {
  const calls = { lstat: [], open: [], close: [] };
  const fake = {
    ...fs,
    constants: constants ?? fs.constants,
    lstatSync(file, options) {
      calls.lstat.push(file);
      const real = fs.lstatSync(file, options);
      return lstat ? lstat(real, file) : real;
    },
    openSync(file, flags, mode) {
      const fd = fs.openSync(file, flags, mode);
      calls.open.push({ file, flags, fd });
      return fd;
    },
    fstatSync(fd, options) {
      const real = fs.fstatSync(fd, options);
      return fstat ? fstat(real, fd) : real;
    },
    closeSync(fd) { calls.close.push(fd); return fs.closeSync(fd); },
  };
  return { fake, calls };
}

// Load a built CommonJS module with node:fs / fs replaced. Relative requires
// resolve from the loaded file, and built modules they reach (for example
// ./regularFileOpen when built with `tsc` instead of the esbuild bundle) are
// loaded the same way, so they see the same fs replacement.
const distRoot = path.resolve(dist, '../..');
function load(name, fsImpl, cache = new Map()) {
  return loadFile(path.join(dist, name), fsImpl, cache);
}
function loadFile(file, fsImpl, cache) {
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} };
  cache.set(file, module);
  const fileRequire = createRequire(file);
  const localRequire = (id) => {
    if (id === 'node:fs' || id === 'fs') return fsImpl;
    if (!id.startsWith('.')) return fileRequire(id);
    const resolved = fileRequire.resolve(id);
    return resolved.startsWith(distRoot + path.sep) && resolved.endsWith('.js')
      ? loadFile(resolved, fsImpl, cache) : fileRequire(id);
  };
  vm.runInThisContext(require('node:module').wrap(fs.readFileSync(file, 'utf8')), { filename: file })(
    module.exports, localRequire, module, file, path.dirname(file));
  return module.exports;
}

const overrideStat = (real, fields) => Object.assign(Object.create(Object.getPrototypeOf(real)), real, fields);
const asSymlink = (real) => Object.assign(overrideStat(real, {}), { isSymbolicLink: () => true, isFile: () => false });
const withoutNofollow = () => { const c = { ...fs.constants }; delete c.O_NOFOLLOW; delete c.O_NONBLOCK; return c; };
const fixture = (name, text) => { const file = path.join(root, name); fs.writeFileSync(file, text); return file; };
const entries = [
  ['LocalContextStore', (mod, file) => new mod.LocalContextStore(path.join(root, `state-${Math.random()}.json`)).addFiles([file]), 'note.md', '# note\n', LOCAL_LINK],
  ['PromptSettingsStore', (mod, file) => mod.readPromptFile(file), 'SKILL.md', SKILL, SKILL_LINK],
];

for (const [name, importFile, fileName, text, message] of entries) {
  test(`B-04 ${name}: lstat reporting a link is rejected before open, without O_NOFOLLOW`, () => {
    const file = fixture(`lstat-${fileName}`, text);
    const { fake, calls } = fakeFs({ lstat: asSymlink, constants: withoutNofollow() });
    assert.throws(() => importFile(load(`${name}.js`, fake), file), { message });
    assert.deepEqual(calls.open, []);
  });

  for (const field of ['ino', 'dev']) {
    test(`B-04 ${name}: file replaced between lstat and open (${field} differs) is rejected and closed`, () => {
      const file = fixture(`swap-${field}-${fileName}`, text);
      const { fake, calls } = fakeFs({ fstat: (real) => overrideStat(real, { [field]: real[field] + (typeof real[field] === 'bigint' ? 1n : 1) }) });
      assert.throws(() => importFile(load(`${name}.js`, fake), file), { message });
      assert.equal(calls.open.length, 1);
      assert.deepEqual(calls.close, [calls.open[0].fd]);
    });
  }

  test(`B-04 ${name}: a regular file imports with valid flags when O_NOFOLLOW is absent`, () => {
    const file = fixture(`ok-${fileName}`, text);
    const constants = withoutNofollow();
    const { fake, calls } = fakeFs({ constants });
    importFile(load(`${name}.js`, fake), file);
    const opened = calls.open.filter(call => call.file === file);
    assert.equal(opened.length, 1);
    assert.equal(opened[0].flags, constants.O_RDONLY);
    assert.ok(Number.isInteger(opened[0].flags));
    assert.ok(calls.close.includes(opened[0].fd));
  });

  test(`B-04 ${name}: a junction or directory link is rejected on the real file system`, (t) => {
    const target = fs.mkdtempSync(path.join(root, 'target-'));
    const link = path.join(root, `junction-${Math.random()}-${fileName}`);
    try { fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir'); }
    catch (error) { t.skip(`cannot create directory link here: ${error.code}`); return; }
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
    const { fake, calls } = fakeFs();
    assert.throws(() => importFile(load(`${name}.js`, fake), link), { message });
    assert.deepEqual(calls.open, []);
  });

  test(`B-04 ${name}: a missing file still raises ENOENT`, () => {
    const { fake } = fakeFs();
    assert.throws(() => importFile(load(`${name}.js`, fake), path.join(root, `missing-${fileName}`)),
      name === 'PromptSettingsStore' ? { code: 'ENOENT' } : /readable regular UTF-8 text file/);
  });
}

test('B-04 openRegularFile keeps O_NOFOLLOW where the platform defines it', () => {
  const file = fixture('posix.md', 'x');
  const constants = { ...fs.constants, O_NOFOLLOW: 0x20000, O_NONBLOCK: 0x800 };
  const flags = [];
  const fake = { ...fakeFs({ constants }).fake, openSync: (f, flag) => { flags.push(flag); return fs.openSync(f, 'r'); } };
  const { openRegularFile } = load('regularFileOpen.js', fake);
  const { fd, size } = openRegularFile(file, () => new Error('reject'));
  fs.closeSync(fd);
  assert.equal(size, 1);
  assert.deepEqual(flags, [(constants.O_RDONLY | 0x20000 | 0x800)]);
});

test('B-04 openRegularFile rejects a file without a usable inode or file ID', () => {
  const file = fixture('zero.md', 'x');
  const { fake, calls } = fakeFs({ lstat: (real) => overrideStat(real, { ino: 0n }) });
  const { openRegularFile } = load('regularFileOpen.js', fake);
  assert.throws(() => openRegularFile(file, () => new Error('reject')), /reject/);
  assert.deepEqual(calls.open, []);
});

test('B-04 openRegularFile rejects an fd that is no longer a regular file and closes it', () => {
  const file = fixture('gone.md', 'x');
  const { fake, calls } = fakeFs({ fstat: (real) => Object.assign(overrideStat(real, {}), { isFile: () => false }) });
  const { openRegularFile } = load('regularFileOpen.js', fake);
  assert.throws(() => openRegularFile(file, () => new Error('reject')), /reject/);
  assert.deepEqual(calls.close, [calls.open[0].fd]);
});
