#!/usr/bin/env node
// Checks the log of `cargo test --frozen --lib` in native-module (run through
// scripts/margin/isolation/run-native-tests.mjs, REF-09b) and proves the
// Rust unit tests really ran:
//   node scripts/margin/rust-test-log.mjs <cargo-test.log> [summary.json]
// The log must hold exactly one libtest run (the crate's lib target) that ran to its
// summary line, with every test passed and none failed, ignored, filtered out or
// measured, one result line per test, and at least the pinned number of tests in total
// and in each module (MACOS_LIB_TESTS). A compile error (no run), a truncated log (no
// summary), zero tests or a shrunk set therefore fail. The pins are for the macOS gates
// runner: on Windows core_audio and sck are not compiled.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The literal #[test] functions per module of native-module/src on macOS (all of them are
// compiled there; speaker/loopback is compiled for tests on every host). When tests are
// added, raise the pins in the same change; never lower them to make a run pass.
export const MACOS_LIB_TESTS = {
  total: 25,
  modules: {
    capture_tail: 2,
    microphone: 4,
    silence_suppression: 3,
    'speaker::core_audio': 3,
    'speaker::sck': 3,
    'speaker::loopback': 10,
  },
};

const RUNNING = /^running (\d+) tests?$/;
const RESULT = /^test result: (\S+)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out(?:;.*)?$/;
const CASE = /^test (\S+) \.\.\. (.+)$/;

// `speaker::loopback::tests::decodes_little_endian_float_frames` -> `speaker::loopback`.
export function moduleOf(name) {
  const parts = name.split('::');
  const at = parts.lastIndexOf('tests');
  return at > 0 ? parts.slice(0, at).join('::') : parts.slice(0, -1).join('::');
}

export function checkRustTestLog(text, pins = MACOS_LIB_TESTS) {
  const lines = text.split(/\r?\n/).map((line) => line.trimEnd());
  const errors = [];
  const running = lines.map((line, i) => [RUNNING.exec(line), i]).filter(([m]) => m);
  const results = lines.map((line, i) => [RESULT.exec(line), i]).filter(([m]) => m);
  if (running.length === 0) errors.push('no "running N tests" line: the test binary did not build or did not start');
  if (running.length > 1) errors.push(`${running.length} test runs in the log; expected only the lib target's`);
  if (results.length === 0) errors.push('no "test result:" line: the log is truncated or the test binary crashed');
  if (results.length > 1) errors.push(`${results.length} "test result:" lines; expected one`);

  const expected = running.length === 1 ? Number(running[0][0][1]) : null;
  const summary = { ran: expected, passed: null, failed: null, ignored: null, measured: null, filteredOut: null, cases: [], failedCases: [], byModule: {} };
  if (running.length === 1 && results.length === 1) {
    const [[m, at]] = results;
    if (at < running[0][1]) errors.push('the "test result:" line comes before the run started');
    Object.assign(summary, { result: m[1], passed: Number(m[2]), failed: Number(m[3]), ignored: Number(m[4]), measured: Number(m[5]), filteredOut: Number(m[6]) });
    if (m[1] !== 'ok') errors.push(`test result is ${m[1]}, not ok`);
    for (const field of ['failed', 'ignored', 'measured', 'filteredOut']) {
      if (summary[field] !== 0) errors.push(`${summary[field]} ${field === 'filteredOut' ? 'filtered out' : field}; expected 0`);
    }
    if (summary.passed !== expected) errors.push(`${summary.passed} passed of ${expected} run`);
    const body = lines.slice(running[0][1] + 1, at);
    for (const line of body) {
      const c = CASE.exec(line);
      if (!c) continue;
      summary.cases.push(c[1]);
      if (c[2] !== 'ok') summary.failedCases.push(`${c[1]} (${c[2]})`);
    }
    if (summary.failedCases.length) errors.push(`not ok: ${summary.failedCases.join(', ')}`);
    if (summary.cases.length !== expected) errors.push(`${summary.cases.length} per-test result lines for ${expected} run`);
    if (new Set(summary.cases).size !== summary.cases.length) errors.push('a test name is reported more than once');
  }

  for (const name of summary.cases) summary.byModule[moduleOf(name)] = (summary.byModule[moduleOf(name)] ?? 0) + 1;
  if (expected !== null && expected < pins.total) errors.push(`${expected} tests ran; at least ${pins.total} are pinned`);
  if (summary.cases.length) {
    for (const [mod, min] of Object.entries(pins.modules)) {
      const got = summary.byModule[mod] ?? 0;
      if (got < min) errors.push(`module ${mod}: ${got} tests ran; at least ${min} are pinned`);
    }
  }
  return { ok: errors.length === 0, errors, summary };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [log, out] = process.argv.slice(2);
  if (!log) {
    console.error('usage: node scripts/margin/rust-test-log.mjs <cargo-test.log> [summary.json]');
    process.exit(2);
  }
  const report = checkRustTestLog(fs.readFileSync(log, 'utf8'));
  const { cases, ...rest } = report.summary;
  if (out) fs.writeFileSync(out, `${JSON.stringify({ log: path.basename(log), pins: MACOS_LIB_TESTS, ok: report.ok, errors: report.errors, ...rest, cases }, null, 2)}\n`);
  console.log(`[rust-tests] ran ${rest.ran ?? '?'}, passed ${rest.passed ?? '?'}, failed ${rest.failed ?? '?'}, ignored ${rest.ignored ?? '?'}, filtered out ${rest.filteredOut ?? '?'}; by module ${JSON.stringify(rest.byModule)}`);
  for (const error of report.errors) console.error(`[rust-tests] ${error}`);
  process.exit(report.ok ? 0 : 1);
}
