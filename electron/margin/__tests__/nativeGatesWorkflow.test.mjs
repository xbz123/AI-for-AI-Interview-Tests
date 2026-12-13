import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// REF-09b: the macOS gates run the Rust unit tests of the whole native-module crate,
// after the native module is collected and uploaded and before the gates, with the
// pinned toolchain (from native-module/), `cargo fetch --locked` first and then
// `cargo test --frozen --lib` through scripts/margin/isolation/run-native-tests.mjs, a
// pipefail tee into ci-evidence (uploaded also on failure), the libtest log checker, and
// a check that the collected
// copies are unchanged by the test link. The checker's own behaviour is covered in
// rustTestLog.test.mjs.
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const WORKFLOW_TEXT = fs.readFileSync(path.join(REPO, '.github/workflows/margin-gates.yml'), 'utf8').replace(/\r\n/g, '\n');
const RUST = 'Rust unit tests (native-module)';
const COLLECT = 'Collect the native module';
const GATES = 'Run gates';

// The steps of jobs.gates as an ordered list of { name, uses, workingDirectory, ifExpr,
// continueOnError, withPath, run }, plus the non-enumerable `fields` (every step key, in
// order) and `raw`. It reads only this workflow's shape: two-space YAML, one `- ` per
// step at the steps indent, scalars or `run: |` blocks; a run scalar it cannot read throws.
export function gatesSteps(text) {
  const lines = text.split('\n');
  // steps: of jobs.gates only: after `jobs:`, after `  gates:`, before the next job.
  const jobsAt = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  const gatesAt = jobsAt < 0 ? -1 : lines.findIndex((line, i) => i > jobsAt && /^  gates:\s*$/.test(line));
  let stepsAt = -1;
  for (let i = gatesAt + 1; gatesAt >= 0 && i < lines.length; i++) {
    if (/^ {0,2}\S/.test(lines[i]) && !/^\s*#/.test(lines[i])) break;
    if (/^    steps:\s*$/.test(lines[i])) { stepsAt = i; break; }
  }
  if (stepsAt < 0) throw new Error('no jobs.gates.steps block');
  const items = [];
  for (let i = stepsAt + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() && !/^\s*#/.test(line) && line.length - line.trimStart().length < 6) break;
    if (/^      - /.test(line)) items.push([`        ${line.slice(8)}`]);
    else if (items.length) items.at(-1).push(line);
  }
  return items.map((item) => {
    const step = { name: null, uses: null, workingDirectory: null, ifExpr: null, continueOnError: null, withPath: null, run: null };
    const fields = [];
    Object.defineProperty(step, 'raw', { value: item.join('\n') });
    Object.defineProperty(step, 'fields', { value: fields });
    for (let i = 0; i < item.length; i++) {
      const m = /^ {8}([A-Za-z-]+):(?: (.*))?$/.exec(item[i]);
      if (!m) continue;
      const [, field, value = ''] = m;
      fields.push(field);
      if (field === 'with') {
        for (let j = i + 1; j < item.length && (!item[j].trim() || /^ {10}/.test(item[j])); j++) {
          const entry = /^ {10}path: (.*)$/.exec(item[j]);
          if (entry) step.withPath = entry[1];
        }
      }
      if (field === 'run') {
        if (value === '|') {
          const block = [];
          for (let j = i + 1; j < item.length && (!item[j].trim() || /^ {10}/.test(item[j])); j++) block.push(item[j].slice(10));
          step.run = block.join('\n').trimEnd();
        } else if (/^[|>"']/.test(value)) throw new Error(`unsupported run scalar: ${value}`);
        else step.run = value;
      }
      if (field === 'name') step.name = value;
      if (field === 'uses') step.uses = value;
      if (field === 'working-directory') step.workingDirectory = value;
      if (field === 'if') step.ifExpr = value;
      if (field === 'continue-on-error') step.continueOnError = value;
    }
    return step;
  });
}

function commandLines(run) {
  return run.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
}

export function checkRustStep(text) {
  const steps = gatesSteps(text);
  const index = (pred, what) => {
    const found = steps.flatMap((step, i) => (pred(step) ? [i] : []));
    assert.equal(found.length, 1, `exactly one ${what} step`);
    return found[0];
  };
  const rust = index((s) => s.name === RUST, `"${RUST}"`);
  const collect = index((s) => s.name === COLLECT, `"${COLLECT}"`);
  const upload = index((s) => /^actions\/upload-artifact@/.test(s.uses ?? '') && /^ {10}name: margin-native-/m.test(s.raw), 'margin-native upload');
  const gates = index((s) => s.name === GATES, `"${GATES}"`);
  // cargo test runs only through the isolated launcher, in this one step.
  index((s) => /run-native-tests\.mjs/.test(s.run ?? ''), 'run-native-tests.mjs');
  assert.ok(!steps.some((s) => /\bcargo\s+test\b/.test(s.run ?? '')), 'no step runs cargo test directly (outside run-native-tests.mjs)');
  assert.ok(collect < upload && upload < rust, 'the Rust tests run after the native module is collected and uploaded');
  assert.ok(rust < gates, 'the Rust tests run before the gates');

  const step = steps[rust];
  // Only these keys: continue-on-error, if:, env:, shell: or timeout overrides would change
  // whether a failure fails the job.
  assert.equal(step.continueOnError, null, 'the Rust step has no continue-on-error');
  assert.equal(step.ifExpr, null, 'the Rust step has no if: condition');
  assert.equal(step.workingDirectory, 'native-module', 'the Rust step runs in native-module (pinned toolchain and cargo config)');
  assert.deepEqual(step.fields, ['name', 'working-directory', 'run'], 'the Rust step has only name, working-directory and run');
  const cmds = commandLines(step.run ?? '');
  assert.equal(cmds[0], 'set -o pipefail', 'the Rust step sets pipefail before anything else');
  const cargo = cmds.filter((line) => /run-native-tests\.mjs/.test(line));
  assert.equal(cargo.length, 1, 'one run-native-tests.mjs command');
  const match = /^node "\$GITHUB_WORKSPACE\/scripts\/margin\/isolation\/run-native-tests\.mjs" test --frozen --lib 2>&1 \| tee -a "\$GITHUB_WORKSPACE\/ci-evidence\/([\w.-]+\.log)"$/.exec(cargo[0]);
  assert.ok(match, `run-native-tests.mjs test --frozen --lib with stderr tee'd into ci-evidence: ${cargo[0]}`);
  const log = match[1];
  const cargoAt = cmds.indexOf(cargo[0]);
  // Dependencies are fetched outside the sandbox right before, with the lock file enforced.
  const fetch = cmds.filter((line) => /\bcargo\s+fetch\b/.test(line));
  assert.equal(fetch.length, 1, 'one cargo fetch command');
  assert.equal(cmds.indexOf(fetch[0]), cargoAt - 1, 'cargo fetch runs right before the isolated tests');
  assert.equal(fetch[0], `cargo fetch --locked --target aarch64-apple-darwin 2>&1 | tee -a "$GITHUB_WORKSPACE/ci-evidence/${log}"`, 'cargo fetch --locked for the runner target, logged');
  const fetchAt = cargoAt - 1;
  // The log starts with its commit, run and toolchain, written before cargo appends to it.
  const header = ['{', 'echo "commit: $GITHUB_SHA"', 'echo "run: $GITHUB_RUN_ID (attempt $GITHUB_RUN_ATTEMPT)"', 'rustc -V', 'cargo -V', `} > "$GITHUB_WORKSPACE/ci-evidence/${log}"`];
  const headerAt = cmds.indexOf('{');
  assert.ok(headerAt > 0 && headerAt + header.length === fetchAt && header.every((line, i) => cmds[headerAt + i] === line),
    'the log header (commit, run, attempt, rustc, cargo) is written to the same log right before cargo fetch');
  // Nothing before the test may swallow a failure; the shell has -e, so a failing line ends the step.
  for (const line of cmds) assert.doesNotMatch(line, /\|\|\s*(?:true\b|:)|set \+e|set \+o pipefail|continue-on-error/, `no failure is swallowed: ${line}`);
  const checker = cmds.findIndex((line) => line.startsWith('node ') && line.includes('scripts/margin/rust-test-log.mjs') && line.includes(`ci-evidence/${log}`));
  assert.ok(checker > cargoAt, 'the libtest log is checked (count, failures, truncation) after cargo test');
  const after = cmds.slice(cargoAt + 1);
  assert.equal(cmds[checker], `node "$GITHUB_WORKSPACE/scripts/margin/rust-test-log.mjs" "$GITHUB_WORKSPACE/ci-evidence/${log}" "$GITHUB_WORKSPACE/ci-evidence/${log.replace(/\.log$/, '.json')}"`,
    'the libtest log checker runs as is, its exit code not swallowed');
  assert.ok(after.includes('cmp index.darwin-arm64.node "$RUNNER_TEMP/native-artifact/index.darwin-arm64.node"'),
    'the native module the gates load is still the collected one');
  assert.ok(after.includes(`cd "$RUNNER_TEMP" && grep -E '^[0-9a-f]{64}  native-artifact/' native-artifact/BUILD-INFO.txt | shasum -a 256 -c -`),
    'the collected copies still match the sha256 sums in BUILD-INFO');
  checkEvidenceUpload(steps);
  return { log };
}

// The last step uploads ci-evidence/ (where the Rust log is) also when an earlier step failed.
function checkEvidenceUpload(steps) {
  const last = steps.at(-1);
  assert.equal(last.ifExpr, 'always()', 'the evidence upload runs always()');
  assert.match(last.uses ?? '', /^actions\/upload-artifact@v\d+$/, 'the last step is actions/upload-artifact');
  assert.equal(last.withPath, 'ci-evidence/', 'the evidence upload takes ci-evidence/');
  assert.equal(last.continueOnError, null, 'the evidence upload has no continue-on-error');
}

test('the macOS gates run the native-module Rust unit tests between the native upload and the gates', () => {
  const { log } = checkRustStep(WORKFLOW_TEXT);
  assert.equal(log, 'rust-unit-tests.log');
});

test('the check fails when the Rust step is missing, misplaced or loses a safeguard', () => {
  const text = WORKFLOW_TEXT;
  const rustBlock = /\n      - name: Rust unit tests \(native-module\)\n(?: {8}.*\n|\n)*?(?=\n?      - |\n?      # )/.exec(text);
  assert.ok(rustBlock, 'the Rust step block is found in the workflow text');
  const without = text.replace(rustBlock[0], '\n');
  const mutate = (from, to) => {
    assert.ok(text.includes(from), `mutation source present: ${from}`);
    return text.replace(from, to);
  };
  const cases = [
    ['step removed', without, /exactly one "Rust unit tests/],
    ['step renamed', mutate(`name: ${RUST}`, 'name: Rust tests'), /exactly one "Rust unit tests/],
    ['step before the collection', without.replace('      - name: Collect the native module\n', `${rustBlock[0].slice(1)}      - name: Collect the native module\n`), /after the native module is collected/],
    ['step after the gates', without.replace('      # Reads only the evidence written above', `${rustBlock[0].slice(1)}      # Reads only the evidence written above`), /before the gates/],
    ['second cargo test step', text.replace('      - name: Run gates\n', '      - name: More\n        run: cargo test\n\n      - name: Run gates\n'), /no step runs cargo test directly/],
    ['second launcher step', text.replace('      - name: Run gates\n', '      - name: More\n        run: node scripts/margin/isolation/run-native-tests.mjs test --frozen\n\n      - name: Run gates\n'), /exactly one run-native-tests\.mjs step/],
    ['cargo test called directly', mutate('node "$GITHUB_WORKSPACE/scripts/margin/isolation/run-native-tests.mjs" test --frozen --lib', 'cargo test --frozen --lib'), /run-native-tests\.mjs/],
    ['direct cargo test added next to the launcher', mutate('          node "$GITHUB_WORKSPACE/scripts/margin/rust-test-log.mjs"', '          cargo test --locked --lib\n          node "$GITHUB_WORKSPACE/scripts/margin/rust-test-log.mjs"'), /no step runs cargo test directly/],
    ['fetch removed', text.replace(/\n {10}cargo fetch .*/, ''), /one cargo fetch command/],
    ['checker failure swallowed with || :', text.replace(/(\n {10}node "\$GITHUB_WORKSPACE\/scripts\/margin\/rust-test-log\.mjs".*)/, '$1 || :'), /swallowed|checker runs as is/],
    ['hash check replaced by echo', text.replace(/\n {10}(cd "\$RUNNER_TEMP" && grep .*BUILD-INFO\.txt \| shasum -a 256 -c -)/, (_, cmd) => `\n          echo "${cmd.replace(/"/g, '')}"`), /sha256 sums in BUILD-INFO/],
    ['module comparison replaced by echo', text.replace(/\n {10}(cmp index\.darwin-arm64\.node .*)/, (_, cmd) => `\n          echo ${cmd}`), /still the collected one/],
    ['fetch failure swallowed', mutate('--target aarch64-apple-darwin 2>&1 |', '--target aarch64-apple-darwin 2>&1 || true |'), /cargo fetch --locked|swallowed/],
    ['fetch without --locked', mutate('cargo fetch --locked --target', 'cargo fetch --target'), /cargo fetch --locked/],
    ['fetch after the tests', text.replace(/(\n {10}cargo fetch .*)(\n {10}node "\$GITHUB_WORKSPACE\/scripts\/margin\/isolation\/run-native-tests\.mjs".*)/, '$2$1'), /cargo fetch runs right before/],
    ['pipefail removed', mutate('          set -o pipefail\n          mkdir -p "$GITHUB_WORKSPACE/ci-evidence"', '          mkdir -p "$GITHUB_WORKSPACE/ci-evidence"'), /pipefail/],
    ['--frozen changed back to --locked', mutate('run-native-tests.mjs" test --frozen --lib', 'run-native-tests.mjs" test --locked --lib'), /test --frozen --lib/],
    ['--frozen removed', mutate('run-native-tests.mjs" test --frozen --lib', 'run-native-tests.mjs" test --lib'), /test --frozen --lib/],
    ['--lib removed', mutate('run-native-tests.mjs" test --frozen --lib', 'run-native-tests.mjs" test --frozen'), /test --frozen --lib/],
    ['a test filter added', mutate('run-native-tests.mjs" test --frozen --lib', 'run-native-tests.mjs" test --frozen --lib microphone'), /test --frozen --lib/],
    ['log outside ci-evidence', mutate('test --frozen --lib 2>&1 | tee -a "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log"', 'test --frozen --lib 2>&1 | tee -a "$RUNNER_TEMP/rust-unit-tests.log"'), /tee'd into ci-evidence/],
    ['tee overwrites the header', mutate('test --frozen --lib 2>&1 | tee -a "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log"', 'test --frozen --lib 2>&1 | tee "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log"'), /tee'd into ci-evidence/],
    ['log header removed', mutate('          {\n            echo "commit: $GITHUB_SHA"\n            echo "run: $GITHUB_RUN_ID (attempt $GITHUB_RUN_ATTEMPT)"\n            rustc -V\n            cargo -V\n          } > "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log"\n', ''), /log header/],
    ['log header without the run id', mutate('            echo "run: $GITHUB_RUN_ID (attempt $GITHUB_RUN_ATTEMPT)"\n            rustc -V\n', '            rustc -V\n'), /log header/],
    ['log header written elsewhere', mutate('          } > "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log"', '          } > "$RUNNER_TEMP/header.log"'), /log header/],
    ['continue-on-error on the step', mutate(`      - name: ${RUST}\n`, `      - name: ${RUST}\n        continue-on-error: true\n`), /no continue-on-error/],
    ['continue-on-error after run', mutate('native-artifact/BUILD-INFO.txt | shasum -a 256 -c -\n', 'native-artifact/BUILD-INFO.txt | shasum -a 256 -c -\n        continue-on-error: true\n'), /no continue-on-error/],
    ['env added to the step', mutate('        working-directory: native-module\n', '        working-directory: native-module\n        env:\n          RUSTFLAGS: ""\n'), /only name, working-directory and run/],
    ['evidence upload path changed', text.replace(/(\n {10}name: margin-gates-\$\{\{ github\.sha \}\}\n {10}path: )ci-evidence\//, '$1other/'), /takes ci-evidence/],
    ['evidence upload replaced by a run step', text.replace(/      - if: always\(\)\n        uses: actions\/upload-artifact@v7\n(?: {10}.*\n| {8}with:\n)+$/, '      - if: always()\n        run: echo skipped\n'), /actions\/upload-artifact/],
    ['evidence upload not always()', text.replace(/      - if: always\(\)\n(        uses: actions\/upload-artifact@v7\n(?: {10}.*\n| {8}with:\n)+)$/, '      - if: success()\n$1'), /runs always/],
    ['stderr not kept', mutate('test --frozen --lib 2>&1 |', 'test --frozen --lib |'), /tee'd into ci-evidence/],
    ['failure swallowed', mutate('test --frozen --lib 2>&1 | tee -a "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log"\n', 'test --frozen --lib 2>&1 | tee -a "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log" || true\n'), /tee'd into ci-evidence|swallowed/],
    ['working directory dropped', mutate('        working-directory: native-module\n', ''), /runs in native-module/],
    ['count check removed', text.replace(/\n {10}node "\$GITHUB_WORKSPACE\/scripts\/margin\/rust-test-log\.mjs".*/, ''), /libtest log is checked/],
    ['module comparison removed', text.replace(/\n {10}cmp index\.darwin-arm64\.node.*/, ''), /still the collected one/],
    ['BUILD-INFO comparison removed', text.replace(/\n {10}.*BUILD-INFO\.txt.*shasum -a 256 -c.*/, ''), /sha256 sums in BUILD-INFO/],
    ['made conditional', mutate(`      - name: ${RUST}\n`, `      - name: ${RUST}\n        if: \${{ inputs.no_cache }}\n`), /no if: condition/],
  ];
  for (const [label, mutated, error] of cases) {
    assert.notEqual(mutated, text, `${label}: the mutation changed the workflow`);
    assert.throws(() => checkRustStep(mutated), error, label);
  }
});

test('the reader reads run blocks and rejects run scalars it cannot read', () => {
  const wf = (steps) => `jobs:\n  gates:\n    runs-on: x\n    steps:\n${steps}`;
  assert.deepEqual(gatesSteps(wf('      - name: A\n        working-directory: d\n        run: |\n          set -o pipefail\n          echo hi\n\n      - uses: x/y@v1\n')), [
    { name: 'A', uses: null, workingDirectory: 'd', ifExpr: null, continueOnError: null, withPath: null, run: 'set -o pipefail\necho hi' },
    { name: null, uses: 'x/y@v1', workingDirectory: null, ifExpr: null, continueOnError: null, withPath: null, run: null },
  ]);
  const [upload] = gatesSteps(wf('      - if: always()\n        uses: actions/upload-artifact@v7\n        continue-on-error: true\n        with:\n          name: n\n          path: ci-evidence/\n'));
  assert.equal(upload.withPath, 'ci-evidence/');
  assert.equal(upload.continueOnError, 'true');
  assert.deepEqual(upload.fields, ['if', 'uses', 'continue-on-error', 'with']);
  assert.throws(() => gatesSteps(wf('      - name: A\n        run: >\n          echo\n')), /unsupported run scalar/);
  assert.throws(() => gatesSteps('jobs:\n  other:\n    steps:\n'), /no jobs.gates.steps/);
  // A job before gates: its steps are not read as the gates' steps.
  const twoJobs = 'jobs:\n  prep:\n    steps:\n      - name: P\n        run: cargo test\n  gates:\n    runs-on: x\n    steps:\n      - name: G\n';
  assert.deepEqual(gatesSteps(twoJobs).map((s) => s.name), ['G']);
  assert.throws(() => gatesSteps('jobs:\n  gates:\n    runs-on: x\n  other:\n    steps:\n      - name: O\n'), /no jobs.gates.steps/);
});
