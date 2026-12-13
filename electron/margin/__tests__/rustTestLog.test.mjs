import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkRustTestLog, moduleOf, MACOS_LIB_TESTS } from '../../../scripts/margin/rust-test-log.mjs';

// Synthetic `cargo test --frozen --lib` logs (libtest's default output) for the checker
// the macOS gates run after the Rust unit tests (REF-09b).
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const SCRIPT = path.join(REPO, 'scripts/margin/rust-test-log.mjs');

const NAMES = Object.entries(MACOS_LIB_TESTS.modules).flatMap(([mod, n]) => Array.from({ length: n }, (_, i) => `${mod}::tests::case_${i}`));
// The workflow writes the commit, run and toolchain first, then cargo appends.
const HEAD = 'commit: 0123abc\nrun: 1 (attempt 1)\nrustc 1.98.1 (48a229cea 2026-09-01)\ncargo 1.98.1\n   Compiling natively-audio v0.1.0 (/w/native-module)\n    Finished `test` profile [unoptimized + debuginfo] target(s) in 61.2s\n     Running unittests src/lib.rs (target/debug/deps/natively_audio-0123)\n\n';
const result = ({ word = 'ok', passed, failed = 0, ignored = 0, measured = 0, filtered = 0 }) =>
  `test result: ${word}. ${passed} passed; ${failed} failed; ${ignored} ignored; ${measured} measured; ${filtered} filtered out; finished in 0.08s\n`;
function log({ names = NAMES, status = () => 'ok', running = names.length, summary } = {}) {
  const lines = names.map((name, i) => `test ${name} ... ${status(name, i)}`).join('\n');
  const passed = names.filter((name, i) => status(name, i) === 'ok').length;
  return `${HEAD}running ${running} tests\n${lines}\n\n${summary ?? result({ word: passed === names.length ? 'ok' : 'FAILED', passed, failed: names.length - passed })}\n`;
}

test('the pins are the literal #[test] counts of native-module/src on macOS', () => {
  // Written out by hand, not derived from MACOS_LIB_TESTS, so the pins and the fixtures
  // below cannot drift together. Lowering any of these needs a reviewed reason.
  assert.deepEqual(MACOS_LIB_TESTS, {
    total: 25,
    modules: { capture_tail: 2, microphone: 4, silence_suppression: 3, 'speaker::core_audio': 3, 'speaker::sck': 3, 'speaker::loopback': 10 },
  });
  assert.equal(Object.values(MACOS_LIB_TESTS.modules).reduce((a, b) => a + b, 0), MACOS_LIB_TESTS.total);
  assert.equal(NAMES.length, 25);
});

test('a full passing run is accepted and counted per module', () => {
  const report = checkRustTestLog(log());
  assert.deepEqual(report.errors, []);
  assert.equal(report.ok, true);
  assert.equal(report.summary.ran, 25);
  assert.equal(report.summary.passed, 25);
  assert.deepEqual(report.summary.byModule, MACOS_LIB_TESTS.modules);
  // CRLF logs and more tests than pinned are fine.
  assert.equal(checkRustTestLog(log({ names: [...NAMES, 'microphone::tests::extra'] }).replace(/\n/g, '\r\n')).ok, true);
  assert.equal(moduleOf('speaker::loopback::tests::decodes'), 'speaker::loopback');
  assert.equal(moduleOf('top_level_case'), '');
});

test('a failing test fails the check and names the case', () => {
  const report = checkRustTestLog(log({ status: (name) => (name === 'speaker::sck::tests::case_1' ? 'FAILED' : 'ok') }));
  assert.equal(report.ok, false);
  assert.ok(report.errors.includes('test result is FAILED, not ok'));
  assert.ok(report.errors.some((e) => e.includes('not ok: speaker::sck::tests::case_1 (FAILED)')));
  assert.ok(report.errors.includes('1 failed; expected 0'));
});

test('a build error, a crash before the summary or zero tests is not a success', () => {
  const build = checkRustTestLog('   Compiling natively-audio v0.1.0\nerror[E0425]: cannot find value `x` in this scope\nerror: could not compile `natively-audio` (lib test) due to 1 previous error\n');
  assert.equal(build.ok, false);
  assert.match(build.errors.join('\n'), /no "running N tests" line/);
  assert.match(build.errors.join('\n'), /no "test result:" line/);

  const truncated = log().split('\n').slice(0, -12).join('\n');
  const cut = checkRustTestLog(truncated);
  assert.equal(cut.ok, false);
  assert.match(cut.errors.join('\n'), /no "test result:" line: the log is truncated/);

  const crashed = `${HEAD}running 25 tests\ntest capture_tail::tests::case_0 ... ok\nerror: test failed, to rerun pass \`--lib\`\n\nCaused by:\n  process didn't exit successfully (signal: 11, SIGSEGV)\n`;
  assert.equal(checkRustTestLog(crashed).ok, false);

  const zero = checkRustTestLog(`${HEAD}running 0 tests\n\n${result({ passed: 0 })}`);
  assert.equal(zero.ok, false);
  assert.ok(zero.errors.includes('0 tests ran; at least 25 are pinned'));
  assert.equal(checkRustTestLog('').ok, false);
});

test('filtered, ignored or a shrunk set of tests does not prove coverage', () => {
  const kept = NAMES.filter((name) => name.startsWith('microphone::'));
  const filtered = checkRustTestLog(log({ names: kept, summary: result({ passed: kept.length, filtered: NAMES.length - kept.length }) }));
  assert.equal(filtered.ok, false);
  assert.ok(filtered.errors.includes('21 filtered out; expected 0'));
  assert.ok(filtered.errors.includes('4 tests ran; at least 25 are pinned'));

  const ignored = checkRustTestLog(log({ status: (_, i) => (i === 0 ? 'ignored' : 'ok'), summary: result({ passed: 24, ignored: 1 }) }));
  assert.equal(ignored.ok, false);
  assert.ok(ignored.errors.includes('1 ignored; expected 0'));
  assert.ok(ignored.errors.some((e) => e.includes('(ignored)')));

  // The macOS-only modules not compiled (as on Windows): total and per-module pins fail.
  const windows = NAMES.filter((name) => !/speaker::(sck|core_audio)::/.test(name));
  const shrunk = checkRustTestLog(log({ names: windows }));
  assert.equal(shrunk.ok, false);
  assert.ok(shrunk.errors.includes('19 tests ran; at least 25 are pinned'));
  assert.ok(shrunk.errors.includes('module speaker::sck: 0 tests ran; at least 3 are pinned'));
  assert.ok(shrunk.errors.includes('module speaker::core_audio: 0 tests ran; at least 3 are pinned'));

  // The same total with one module gone (another grew) still fails on the module pin.
  const swapped = [...NAMES.filter((name) => !name.startsWith('speaker::sck::')), 'microphone::tests::a', 'microphone::tests::b', 'microphone::tests::c'];
  const moved = checkRustTestLog(log({ names: swapped }));
  assert.deepEqual(moved.errors, ['module speaker::sck: 0 tests ran; at least 3 are pinned']);
});

test('summary numbers that disagree with the per-test lines, or several runs, are rejected', () => {
  const missingLines = checkRustTestLog(log({ names: NAMES.slice(1), running: 25, summary: result({ passed: 25 }) }));
  assert.equal(missingLines.ok, false);
  assert.ok(missingLines.errors.includes('24 per-test result lines for 25 run'));

  const short = checkRustTestLog(log({ summary: result({ passed: 24 }) }));
  assert.ok(short.errors.includes('24 passed of 25 run'));

  const duplicated = checkRustTestLog(log({ names: [...NAMES.slice(0, 24), NAMES[0]] }));
  assert.ok(duplicated.errors.includes('a test name is reported more than once'));

  const twice = checkRustTestLog(log() + log());
  assert.equal(twice.ok, false);
  assert.ok(twice.errors.includes('2 test runs in the log; expected only the lib target\'s'));

  const measured = checkRustTestLog(log({ summary: result({ passed: 25, measured: 1 }) }));
  assert.ok(measured.errors.includes('1 measured; expected 0'));
});

test('the command line exits 1 on a bad log, 0 on a good one, and writes the summary', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rust-test-log-'));
  try {
    const run = (text) => {
      fs.writeFileSync(path.join(dir, 'rust.log'), text);
      return spawnSync(process.execPath, [SCRIPT, path.join(dir, 'rust.log'), path.join(dir, 'rust.json')], { encoding: 'utf8', windowsHide: true });
    };
    const good = run(log());
    assert.equal(good.status, 0, good.stderr);
    assert.match(good.stdout, /ran 25, passed 25, failed 0, ignored 0, filtered out 0/);
    const summary = JSON.parse(fs.readFileSync(path.join(dir, 'rust.json'), 'utf8'));
    assert.equal(summary.ok, true);
    assert.equal(summary.cases.length, 25);

    const bad = run(log({ status: (_, i) => (i === 3 ? 'FAILED' : 'ok') }));
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /test result is FAILED/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'rust.json'), 'utf8')).ok, false);

    assert.equal(spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', windowsHide: true }).status, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
