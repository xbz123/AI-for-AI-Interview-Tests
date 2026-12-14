import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// AG-74 / PLAN R13-R14: thin structural contracts for the two release workflows. The
// rules themselves live in release-preflight.mjs and release-publish.mjs (their own
// tests); this file only checks that the workflows wire them in the right places.
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const read = (name) => fs.readFileSync(path.join(REPO, '.github/workflows', name), 'utf8').replace(/\r\n/g, '\n');
const WORKFLOWS = { release: read('margin-release.yml'), test: read('margin-test-release.yml') };
const PREFLIGHT_SHA = '${{ needs.preflight.outputs.sha }}';

// A deliberately small YAML reader for this one workflow shape, so the test needs no
// YAML dependency. It locates `jobs.<job>.steps` by indentation and reads each step's
// `name`, its `env` mapping and its `run` block scalar. Anything it does not
// understand inside those parts throws instead of being guessed.
const indentOf = (line) => line.length - line.trimStart().length;
const isBlank = (line) => line.trim() === '' || line.trimStart().startsWith('#');
const stripComment = (value) => value.replace(/\s+#.*$/, '');
const key = (line) => /^\s*([A-Za-z0-9_-]+):(?:\s+(.*?))?\s*$/.exec(stripComment(line));

// Returns the lines of the mapping block that belongs to the key line at `start`.
function childBlock(lines, start) {
  const parent = indentOf(lines[start]);
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (!isBlank(lines[i]) && indentOf(lines[i]) <= parent) break;
    out.push(lines[i]);
  }
  return out;
}

function findKey(lines, name, indent) {
  return lines.findIndex((line) => !isBlank(line) && indentOf(line) === indent && key(line)?.[1] === name);
}

// The lines of the mapping under jobs.<job>.
function jobBody(text, job) {
  const lines = text.split(/\r?\n/);
  const jobsAt = findKey(lines, 'jobs', 0);
  if (jobsAt < 0) throw new Error('no top-level jobs:');
  const jobs = childBlock(lines, jobsAt);
  const jobIndent = indentOf(jobs.find((line) => !isBlank(line)));
  const jobAt = findKey(jobs, job, jobIndent);
  if (jobAt < 0) throw new Error(`no job ${job}`);
  return childBlock(jobs, jobAt);
}

// The `key: value` fields of one mapping block; each keeps its nested lines.
function fields(lines) {
  const first = lines.find((line) => !isBlank(line));
  if (first === undefined) return {};
  const indent = indentOf(first);
  const out = {};
  lines.forEach((line, i) => {
    if (isBlank(line) || indentOf(line) !== indent) return;
    const match = key(line);
    if (!match) throw new Error(`unreadable field: ${line}`);
    out[match[1]] = { value: match[2] ?? '', block: childBlock(lines, i) };
  });
  return out;
}

// A flat mapping of scalars, such as permissions, env, with or outputs.
function scalars(lines) {
  return Object.fromEntries(Object.entries(fields(lines)).map(([name, field]) => {
    if (field.block.some((line) => !isBlank(line))) throw new Error(`${name} is not a scalar`);
    return [name, field.value];
  }));
}

const jobFields = (text, job) => fields(jobBody(text, job));

export function jobSteps(text, job) {
  const body = jobBody(text, job);
  const bodyIndent = indentOf(body.find((line) => !isBlank(line)));
  const stepsAt = findKey(body, 'steps', bodyIndent);
  if (stepsAt < 0) throw new Error(`job ${job} has no steps:`);
  if (key(body[stepsAt])[2]) throw new Error(`job ${job} steps: is not a block list`);
  const stepLines = childBlock(body, stepsAt);
  const itemIndent = indentOf(stepLines.find((line) => !isBlank(line)));
  const items = [];
  for (const line of stepLines) {
    if (!isBlank(line) && indentOf(line) === itemIndent && line.trimStart().startsWith('- ')) items.push([]);
    else if (!isBlank(line) && indentOf(line) <= itemIndent) throw new Error(`unexpected line in ${job} steps: ${line}`);
    if (items.length) items.at(-1).push(line);
  }
  return items.map((item) => parseStep(item, itemIndent + 2));
}

function parseStep(item, fieldIndent) {
  // The first field sits on the `- ` line; normalise it to the same indent as the rest.
  const lines = [' '.repeat(fieldIndent) + item[0].trimStart().slice(2), ...item.slice(1)];
  const step = { env: null, run: null, name: null, id: null, uses: null, with: null };
  for (let i = 0; i < lines.length; i++) {
    if (isBlank(lines[i]) || indentOf(lines[i]) !== fieldIndent) continue;
    const match = key(lines[i]);
    if (!match) throw new Error(`unreadable step field: ${lines[i]}`);
    const [, field, value = ''] = match;
    const block = childBlock(lines, i);
    if (field === 'name') step.name = value;
    if (field === 'id') step.id = value;
    if (field === 'uses') step.uses = value;
    if (field === 'with') {
      if (value) throw new Error('inline with is not supported');
      // A block value (such as `path: |`) is its trimmed lines joined with newlines.
      step.with = Object.fromEntries(Object.entries(fields(block)).map(([name, entry]) => [name,
        entry.value === '|' ? entry.block.map((line) => line.trim()).filter(Boolean).join('\n') : entry.value]));
    }
    if (field === 'env') {
      if (value) throw new Error('inline env is not supported');
      step.env = {};
      for (const line of block) {
        if (isBlank(line)) continue;
        const entry = key(line);
        if (!entry) throw new Error(`unreadable env entry: ${line}`);
        step.env[entry[1]] = entry[2] ?? '';
      }
    }
    if (field === 'run') {
      if (value !== '|') {
        if (/^[|>]/.test(value) || /^["']/.test(value)) throw new Error(`unsupported run scalar: ${value}`);
        // The raw text after `run:`, so a trailing ` # ...` is not silently dropped.
        step.run = lines[i].trimStart().slice('run:'.length).trim();
        continue;
      }
      // A block scalar ends at the first non-empty line indented less than its first
      // line (such as a YAML comment above the next step).
      const first = block.find((line) => line.trim());
      const runIndent = first === undefined ? 0 : indentOf(first);
      const end = block.findIndex((line) => line.trim() && indentOf(line) < runIndent);
      step.run = (end < 0 ? block : block.slice(0, end)).map((line) => line.slice(runIndent)).join('\n');
    }
  }
  return step;
}

const PLATFORMS = ['macos', 'windows'];
const top = (text) => fields(text.split('\n'));
const runText = (steps) => steps.map((step) => step.run ?? '').join('\n');
const isEmptyMap = (field) => field?.value === '{}' && !field.block.some((line) => !isBlank(line));

// 1. Each workflow takes only its own tags, runs only in this repository, grants
// nothing workflow-wide, keeps the preflight read-only and lets only platform jobs write.
function checkTriggersAndPermissions(text, mode) {
  const patterns = [...top(text).on.block.join('\n').matchAll(/'([^']+)'/g)].map((match) => match[1]);
  const pre = jobFields(text, 'preflight');
  assert.match(pre.if?.value ?? '', /^github\.repository == 'xbz123\/AI-for-AI-Interview-Tests' && /, `${mode}: only this repository`);
  if (mode === 'release') {
    assert.ok(patterns.includes('!margin-v*-test.*') && patterns.filter((p) => !p.startsWith('!')).every((p) => !p.includes('test')), 'release: test tags excluded');
    assert.match(pre.if.value, / && !contains\(github\.ref_name, '-test\.'\)$/, 'release: preflight skips test tags');
  } else {
    assert.ok(patterns.length > 0 && patterns.every((p) => p.includes('-test.')), 'test: only test tags');
    assert.match(pre.if.value, / && contains\(github\.ref_name, '-test\.'\)$/, 'test: preflight needs a test tag');
  }
  assert.ok(isEmptyMap(top(text).permissions), `${mode}: top-level permissions: {}`);
  assert.deepEqual(scalars(pre.permissions?.block ?? []), { contents: 'read', actions: 'read' }, `${mode}: preflight is read-only`);
  for (const platform of PLATFORMS) {
    assert.deepEqual(scalars(jobFields(text, platform).permissions?.block ?? []), { contents: 'write' }, `${mode} ${platform}: contents: write`);
  }
}

// 2. The preflight checks out full history, decides with main's copy of the script,
// queries only successful main runs and installs or builds nothing.
function checkPreflightJob(text, mode) {
  const steps = jobSteps(text, 'preflight');
  const checkout = steps.filter((step) => String(step.uses).startsWith('actions/checkout@'));
  assert.ok(checkout.length === 1 && checkout[0].with?.['fetch-depth'] === '0', `${mode}: preflight fetch-depth: 0`);
  const runs = runText(steps);
  assert.ok(runs.includes('git show refs/remotes/origin/main:scripts/margin/release-preflight.mjs > "$RUNNER_TEMP/release-preflight.mjs"'), `${mode}: script taken from main`);
  const scripts = [...runs.matchAll(/\bnode\s+(\S*release-preflight\.mjs\S*)\s+(\S+)/g)];
  assert.deepEqual(scripts.map((match) => match[2]).sort(), ['remote-tag', mode === 'release' ? 'check' : 'check-test'].sort(), `${mode}: remote-tag and the decision run`);
  assert.ok(scripts.every((match) => match[1] === '"$RUNNER_TEMP/release-preflight.mjs"'), `${mode}: preflight runs main's script, not the tagged one`);
  assert.ok(runs.includes('test "$(git rev-parse HEAD)" = "$GITHUB_SHA"'), `${mode}: preflight checks HEAD`);
  assert.ok(runs.includes('git merge-base --is-ancestor "$GITHUB_SHA" refs/remotes/origin/main'), `${mode}: on-main check`);
  const queries = [...runs.matchAll(/actions\/workflows\/[^"]+/g)].map((match) => match[0]);
  assert.ok(queries.length > 0 && queries.every((query) => query.includes('&branch=main&status=success&per_page=100')), `${mode}: only successful main runs`);
  assert.doesNotMatch(runs, /\bnpm (ci|install)\b|build-local|build-native|setup:native|run-gates/, `${mode}: preflight builds nothing`);
  const outputs = Object.keys(scalars(jobFields(text, 'preflight').outputs?.block ?? [])).sort();
  const expected = ['gates_run_id', 'platform', 'sha', 'version', ...(mode === 'release' ? ['windows_run_id'] : [])].sort();
  assert.deepEqual(outputs, expected, `${mode}: preflight outputs`);
}

// 3. Each platform job waits for the preflight, starts only for its platform and builds
// exactly the preflighted commit; runs for one tag never overlap.
function checkPlatformJobs(text, mode) {
  const concurrency = scalars(top(text).concurrency?.block ?? []);
  assert.ok(concurrency.group?.includes('${{ github.ref_name }}') && concurrency['cancel-in-progress'] === 'false', `${mode}: one run per tag at a time`);
  for (const platform of PLATFORMS) {
    const job = jobFields(text, platform);
    assert.equal(job.needs?.value, 'preflight', `${mode} ${platform}: needs preflight`);
    assert.equal(job.if?.value, `needs.preflight.outputs.platform == '${platform}'`, `${mode} ${platform}: platform if`);
    assert.doesNotMatch(jobBody(text, platform).join('\n'), /always\(\) &&|continue-on-error/, `${mode} ${platform}: cannot bypass the preflight`);
    const checkout = jobSteps(text, platform).filter((step) => String(step.uses).startsWith('actions/checkout@'));
    assert.ok(checkout.length === 1 && checkout[0].with?.ref === PREFLIGHT_SHA, `${mode} ${platform}: checks out the preflighted sha`);
  }
}

// 4. HEAD is confirmed and assert-target runs before any toolchain, install or build.
function checkTargetBeforeBuild(text, mode) {
  for (const platform of PLATFORMS) {
    const steps = jobSteps(text, platform);
    const at = (match) => steps.findIndex(match);
    const checkout = at((step) => String(step.uses).startsWith('actions/checkout@'));
    const head = at((step) => step.run === 'test "$(git rev-parse HEAD)" = "$SHA"');
    const node = at((step) => String(step.uses).startsWith('actions/setup-node@'));
    const target = at((step) => (step.run ?? '').includes(`release-publish.mjs assert-target --mode ${mode} `) && (step.run ?? '').includes(`--platform ${platform} `));
    const build = at((step) => /rustup|\bnpm ci\b|setup:native|build-native|build-local/.test(step.run ?? ''));
    assert.ok(checkout >= 0 && head > checkout && node > head && target > node && build > target, `${mode} ${platform}: HEAD and assert-target before building`);
  }
}

// 5. Delivery goes through release-publish.mjs publish only; no draft reuse.
function checkPublish(text, mode) {
  for (const platform of PLATFORMS) {
    const steps = jobSteps(text, platform);
    const publish = steps.filter((step) => (step.run ?? '').includes(`release-publish.mjs publish --mode ${mode} `));
    assert.equal(publish.length, 1, `${mode} ${platform}: one publish step`);
    assert.ok(steps.indexOf(publish[0]) > steps.findIndex((step) => /build-local/.test(step.run ?? '')), `${mode} ${platform}: publish after building`);
  }
  assert.doesNotMatch(text, /\bgh release\b/, `${mode}: no gh release outside release-publish.mjs`);
  if (mode === 'release') assert.doesNotMatch(text, /edit --draft|delete-asset|existing_draft/, 'release: no draft reuse');
}

// 6. Workflow artifacts hold reports only, never the apps or the release assets (PLAN R15).
function checkArtifacts(text, mode) {
  for (const platform of PLATFORMS) {
    for (const step of jobSteps(text, platform).filter((entry) => String(entry.uses).startsWith('actions/upload-artifact@'))) {
      assert.doesNotMatch(step.with?.path ?? '', /\.app\b|\.exe\b|\.dmg\b|\.zip\b|release-assets/, `${mode} ${platform}: artifacts are reports only`);
    }
  }
}

const CONTRACTS = [
  ['tags, repository and permissions', checkTriggersAndPermissions],
  ['a read-only preflight with main\'s script', checkPreflightJob],
  ['platform jobs bound to the preflighted sha', checkPlatformJobs],
  ['assert-target before any build', checkTargetBeforeBuild],
  ['delivery through release-publish.mjs', checkPublish],
  ['report-only artifacts', checkArtifacts],
];

for (const [name, check] of CONTRACTS) {
  test(`both release workflows: ${name}`, () => {
    for (const [mode, text] of Object.entries(WORKFLOWS)) check(text, mode);
  });
}

// Applies one change and insists it applied.
function mutate(text, from, to) {
  const changed = text.replace(from, to);
  assert.notEqual(changed, text, `mutation applies: ${from}`);
  return changed;
}

test('the contracts catch the three dangerous regressions', () => {
  const release = WORKFLOWS.release;
  assert.throws(() => checkPreflightJob(mutate(release, 'node "$RUNNER_TEMP/release-preflight.mjs" check ', 'node scripts/margin/release-preflight.mjs check '), 'release'),
    /runs main's script/, 'preflight runs the tagged commit\'s script');
  assert.throws(() => checkPlatformJobs(mutate(release, `        with:\n          ref: ${PREFLIGHT_SHA}\n`, ''), 'release'),
    /checks out the preflighted sha/, 'checkout ref no longer bound to the preflighted sha');
  assert.throws(() => checkArtifacts(mutate(release, '${{ runner.temp }}/margin-source/MANIFEST.json', '${{ runner.temp }}/release-assets'), 'release'),
    /artifacts are reports only/, 'release assets uploaded as an artifact');
});
