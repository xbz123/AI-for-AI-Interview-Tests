import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The release workflow's attach steps `cd` out of the checkout before uploading, where
// `gh` can no longer infer the repository from a git remote. Each platform job's
// "Attach to the draft release" step must therefore set env.GH_REPO to this repository.
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const WORKFLOW_TEXT = fs.readFileSync(path.join(REPO, '.github/workflows/margin-release.yml'), 'utf8');
const ATTACH = 'Attach to the draft release';
const EXPECTED_REPO = '${{ github.repository }}';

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
      // Block values (such as `path: |`) keep only their indicator.
      step.with = Object.fromEntries(Object.entries(fields(block)).map(([name, entry]) => [name, entry.value]));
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

function checkAttachSteps(text) {
  for (const job of ['macos', 'windows']) {
    const attach = jobSteps(text, job).filter((step) => step.name === ATTACH);
    assert.equal(attach.length, 1, `job ${job} has exactly one "${ATTACH}" step`);
    const [step] = attach;
    assert.equal(step.env?.GH_REPO, EXPECTED_REPO, `job ${job} "${ATTACH}" sets env.GH_REPO`);
    assert.match(step.run ?? '', /^\s*gh release upload\b/m, `job ${job} "${ATTACH}" runs gh release upload`);
  }
}

test('each platform job attaches release assets with GH_REPO set to this repository', () => {
  checkAttachSteps(WORKFLOW_TEXT);
});

test('the check fails when GH_REPO is missing or points elsewhere', () => {
  const line = /^\s+GH_REPO: \$\{\{ github\.repository \}\}\n/m;
  assert.match(WORKFLOW_TEXT.replace(/\r\n/g, '\n'), line);
  const text = WORKFLOW_TEXT.replace(/\r\n/g, '\n');
  const removedOnce = text.replace(line, '');
  assert.throws(() => checkAttachSteps(removedOnce), /sets env\.GH_REPO/);
  const other = text.replace(/GH_REPO: \$\{\{ github\.repository \}\}/, 'GH_REPO: other/repo');
  assert.throws(() => checkAttachSteps(other), /sets env\.GH_REPO/);
  // GH_REPO written into the run text, or a --repo flag, does not count as the env setting.
  const inRun = text.replace(line, '').replace(/gh release upload/, 'GH_REPO=${{ github.repository }} gh release upload --repo "$GITHUB_REPOSITORY"');
  assert.throws(() => checkAttachSteps(inRun), /sets env\.GH_REPO/);
  // Dropping the upload, or the whole step, also fails.
  assert.throws(() => checkAttachSteps(text.replace(/gh release upload/g, 'echo')), /runs gh release upload/);
  assert.throws(() => checkAttachSteps(text.replace(/- name: Attach to the draft release/, '- name: Something else')), /exactly one/);
});

test('the reader handles a commented steps: key and rejects shapes it cannot read', () => {
  const minimal = (steps) => `jobs:\n  macos:\n    runs-on: x\n    ${steps}\n      - name: ${ATTACH}\n        env:\n          GH_REPO: ${EXPECTED_REPO} # pinned\n        run: |\n          gh release upload "$T" * --clobber\n`;
  const [step] = jobSteps(minimal('steps: # the steps'), 'macos');
  assert.deepEqual(step, { name: ATTACH, env: { GH_REPO: EXPECTED_REPO }, run: 'gh release upload "$T" * --clobber\n', id: null, uses: null, with: null });
  assert.throws(() => jobSteps(minimal('steps: []'), 'macos'), /not a block list/);
  assert.throws(() => jobSteps(minimal('steps: # x'), 'windows'), /no job windows/);
});

// Test releases (PLAN R14): a read-only preflight decides; each platform job depends on
// it, starts only for its platform, builds exactly the preflighted commit and rechecks
// the remote tag before creating the prerelease and before uploading.
const TEST_WORKFLOW_TEXT = fs.readFileSync(path.join(REPO, '.github/workflows/margin-test-release.yml'), 'utf8').replace(/\r\n/g, '\n');
const PREFLIGHT_SHA = '${{ needs.preflight.outputs.sha }}';
const TOKEN = '${{ github.token }}';
// The shell of these steps is pinned word for word: a parser of bash control flow
// (if/then/fi, `||` across lines, comments) would always have gaps, so any change to
// them must update the expected text here and be reviewed again. Only CRLF and blank
// lines around a block are normalised.
const PINNED_RUNS = {
  preflight: new Map([
    ["Take the preflight script from main", String.raw`git show refs/remotes/origin/main:scripts/margin/release-preflight.mjs > "$RUNNER_TEMP/release-preflight.mjs"
grep -q "'check-test'" "$RUNNER_TEMP/release-preflight.mjs"
grep -q "'remote-tag'" "$RUNNER_TEMP/release-preflight.mjs"`],
    ["Check the remote tag and the checkout", String.raw`node "$RUNNER_TEMP/release-preflight.mjs" remote-tag --tag "$GITHUB_REF_NAME" --sha "$GITHUB_SHA"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"`],
    ["Gather test release facts", String.raw`if git merge-base --is-ancestor "$GITHUB_SHA" refs/remotes/origin/main; then on_main=yes; else on_main=no; fi
echo "commit $GITHUB_SHA, on main: $on_main"
gh api "repos/$GITHUB_REPOSITORY/actions/workflows/margin-gates.yml/runs?head_sha=$GITHUB_SHA&branch=main&status=success&per_page=100" > "$RUNNER_TEMP/gates-runs.json"
echo "on_main=$on_main" >> "$GITHUB_OUTPUT"`],
    ["Test release preflight", String.raw`node "$RUNNER_TEMP/release-preflight.mjs" check-test --tag "$GITHUB_REF_NAME" --sha "$GITHUB_SHA" \
  --on-main "$ON_MAIN" --package package.json --gates-runs "$RUNNER_TEMP/gates-runs.json"`],
  ]),
  windows: new Map([
    ["Check the checkout is the preflighted commit", String.raw`test "$(git rev-parse HEAD)" = "$SHA"`],
    ["Publish to the prerelease", String.raw`pkg="$RUNNER_TEMP/margin-package/temp"
cp "$pkg/builder/temp-Setup-$(node -p "require('./package.json').version").exe" "$RUNNER_TEMP/Margin-temp-$GITHUB_REF_NAME-x64-setup.exe"
cp "$pkg/BUILD-INFO.txt" "$RUNNER_TEMP/BUILD-INFO-windows.txt"
if ! gh release view "$GITHUB_REF_NAME" >/dev/null 2>&1; then
  node scripts/margin/release-preflight.mjs remote-tag --tag "$GITHUB_REF_NAME" --sha "$SHA"
  gh release create "$GITHUB_REF_NAME" --verify-tag --prerelease --title "Margin test $GITHUB_REF_NAME" \
    --notes "Unsigned temp-identity test build of $SHA for Windows x64. Windows SmartScreen will warn before the first launch."
fi
test "$(gh release view "$GITHUB_REF_NAME" --json isDraft,isPrerelease --jq '"\(.isDraft) \(.isPrerelease)"')" = 'false true'
node scripts/margin/release-preflight.mjs remote-tag --tag "$GITHUB_REF_NAME" --sha "$SHA"
gh release upload "$GITHUB_REF_NAME" "$RUNNER_TEMP/Margin-temp-$GITHUB_REF_NAME-x64-setup.exe" "$RUNNER_TEMP/BUILD-INFO-windows.txt" --clobber`],
  ]),
  macos: new Map([
    ["Check the checkout is the preflighted commit", String.raw`test "$(git rev-parse HEAD)" = "$SHA"`],
    ["Publish to the prerelease", String.raw`pkg="$RUNNER_TEMP/margin-package/temp"
cp "$pkg/temp-temp-arm64.zip" "$RUNNER_TEMP/Margin-temp-$GITHUB_REF_NAME-arm64.zip"
cp "$pkg/BUILD-INFO.txt" "$RUNNER_TEMP/BUILD-INFO-macos.txt"
if ! gh release view "$GITHUB_REF_NAME" >/dev/null 2>&1; then
  node scripts/margin/release-preflight.mjs remote-tag --tag "$GITHUB_REF_NAME" --sha "$SHA"
  gh release create "$GITHUB_REF_NAME" --verify-tag --prerelease --title "Margin test $GITHUB_REF_NAME" \
    --notes "Unsigned, ad hoc signed temp-identity test build of $SHA for Apple Silicon Macs. Open it with right-click > Open the first time."
fi
test "$(gh release view "$GITHUB_REF_NAME" --json isDraft,isPrerelease --jq '"\(.isDraft) \(.isPrerelease)"')" = 'false true'
node scripts/margin/release-preflight.mjs remote-tag --tag "$GITHUB_REF_NAME" --sha "$SHA"
gh release upload "$GITHUB_REF_NAME" "$RUNNER_TEMP/Margin-temp-$GITHUB_REF_NAME-arm64.zip" "$RUNNER_TEMP/Margin-temp-$GITHUB_REF_NAME-arm64.dmg" "$RUNNER_TEMP/BUILD-INFO-macos.txt" --clobber`],
  ]),
};
const normaliseRun = (run) => String(run ?? '').replace(/\r\n/g, '\n').replace(/^(?:[ \t]*\n)+/, '').replace(/(?:\n[ \t]*)+$/, '');

function checkPinnedRuns(job, steps) {
  for (const [name, expected] of PINNED_RUNS[job]) {
    const found = steps.filter((step) => step.name === name);
    assert.equal(found.length, 1, `${job} has exactly one step "${name}"`);
    assert.ok(normaliseRun(found[0].run) === expected,
      `${job} step "${name}" run text differs from the pinned text; 改这段脚本须同步更新测试中的期望文本并重新审查`);
  }
}

function checkTestReleaseWorkflow(text) {
  const top = fields(text.split('\n'));
  assert.ok(top.permissions, 'the workflow sets top-level permissions');
  assert.ok(top.permissions.value === '{}' && !top.permissions.block.some((line) => !isBlank(line)), 'no workflow-wide permissions');

  const pre = jobFields(text, 'preflight');
  assert.deepEqual(scalars(pre.permissions?.block ?? []), { contents: 'read', actions: 'read' }, 'preflight is read-only');
  assert.deepEqual(scalars(pre.outputs?.block ?? []), {
    sha: '${{ steps.check.outputs.sha }}', platform: '${{ steps.check.outputs.platform }}', version: '${{ steps.check.outputs.version }}',
  }, 'preflight outputs come from check-test');
  assert.doesNotMatch(jobBody(text, 'preflight').join('\n'), /always\(\)|continue-on-error/, 'preflight cannot be bypassed');
  const preSteps = jobSteps(text, 'preflight');
  assert.doesNotMatch(preSteps.map((step) => step.run ?? '').join('\n'), /\bnpm (ci|install)\b|build-local|run-gates/, 'preflight installs and builds nothing');
  const preCheckout = preSteps.filter((step) => String(step.uses).startsWith('actions/checkout@'));
  assert.ok(preCheckout.length === 1 && preCheckout[0].with?.['fetch-depth'] === '0', 'preflight checks out full history and tags (fetch-depth: 0)');
  checkPinnedRuns('preflight', preSteps);
  const index = (name) => preSteps.findIndex((step) => step.name === name);
  const facts = preSteps[index('Gather test release facts')];
  const check = preSteps[index('Test release preflight')];
  assert.equal(facts.id, 'facts', 'the facts step has id facts');
  assert.equal(check.id, 'check', 'the decision step has id check');
  assert.deepEqual(facts.env, { GH_TOKEN: TOKEN }, 'preflight facts step gets only GH_TOKEN');
  assert.deepEqual(check.env, { ON_MAIN: '${{ steps.facts.outputs.on_main }}' }, 'ON_MAIN is the facts step on_main');
  const order = [preSteps.indexOf(preCheckout[0]), ...[...PINNED_RUNS.preflight.keys()].map(index)];
  assert.ok(order.every((at, i) => i === 0 || at > order[i - 1]), 'preflight checks out, takes main\'s script, checks the tag, gathers facts, then decides');

  for (const platform of ['windows', 'macos']) {
    const job = jobFields(text, platform);
    assert.equal(job.needs?.value, 'preflight', `${platform} needs preflight`);
    assert.equal(job.if?.value, `needs.preflight.outputs.platform == '${platform}'`, `${platform} starts only for its platform`);
    assert.doesNotMatch(jobBody(text, platform).join('\n'), /always\(\)|continue-on-error/, `${platform} cannot bypass preflight`);
    assert.deepEqual(scalars(job.permissions?.block ?? []), { contents: 'write' }, `${platform} alone may write contents`);
    assert.equal(scalars(job.env?.block ?? []).SHA, PREFLIGHT_SHA, `${platform} SHA is the preflighted commit`);
    const steps = jobSteps(text, platform);
    const at = (what, match) => {
      const found = steps.map((step, i) => (match(step) ? i : -1)).filter((i) => i >= 0);
      assert.equal(found.length, 1, `${platform} has exactly one step that ${what}`);
      return found[0];
    };
    const checkout = at('checks out', (step) => String(step.uses).startsWith('actions/checkout@'));
    assert.equal(steps[checkout].with?.ref, PREFLIGHT_SHA, `${platform} checks out the preflighted commit`);
    checkPinnedRuns(platform, steps);
    const head = at('confirms HEAD', (step) => step.name === 'Check the checkout is the preflighted commit');
    const install = at('runs npm ci', (step) => /^npm ci\b/m.test(step.run ?? ''));
    const build = at('packages the app', (step) => /build-local\.cjs/.test(step.run ?? ''));
    const publish = at('publishes', (step) => step.name === 'Publish to the prerelease');
    assert.deepEqual(steps[publish].env, { GH_TOKEN: TOKEN }, `${platform} publish step gets only GH_TOKEN`);
    assert.ok(checkout < head && head < install && install < build && build < publish, `${platform} confirms HEAD before installing, building and publishing`);
  }
}

// Applies one in-memory change inside jobs.<job> (or the whole text) and insists it applied.
function mutate(text, job, from, to) {
  let start = 0;
  let end = text.length;
  if (job) {
    start = text.indexOf(`\n  ${job}:\n`);
    assert.ok(start >= 0, `job ${job} present`);
    const next = /\n {2}[A-Za-z0-9_-]+:\n/g;
    next.lastIndex = start + 1;
    end = next.exec(text)?.index ?? text.length;
  }
  const section = text.slice(start, end);
  const changed = typeof to === 'function' ? to(section) : section.replace(from, to);
  assert.notEqual(changed, section, `mutation applies in ${job ?? 'workflow'}: ${from}`);
  return text.slice(0, start) + changed + text.slice(end);
}

test('the test release workflow gates both platforms on a read-only preflight and the preflighted sha', () => {
  checkTestReleaseWorkflow(TEST_WORKFLOW_TEXT);
});

test('the test release check fails when any platform link, permission or pinned script is changed', () => {
  const t = TEST_WORKFLOW_TEXT;
  const pinned = (job, step) => new RegExp(`${job} step "${step}" run text differs from the pinned text`);
  const PRE_TAG = 'Check the remote tag and the checkout';
  const PRE_FACTS = 'Gather test release facts';
  const PRE_CHECK = 'Test release preflight';
  const cases = [
    // structure
    ['global write permission restored', mutate(t, null, /^permissions: \{\}$/m, 'permissions:\n  contents: write'), /no workflow-wide permissions/],
    ['global permissions dropped', mutate(t, null, /^permissions: \{\}\n/m, ''), /top-level permissions/],
    ['preflight may write', mutate(t, 'preflight', 'contents: read', 'contents: write'), /preflight is read-only/],
    ['preflight installs dependencies', mutate(t, 'preflight', '      - name: Test release preflight', '      - run: npm ci\n\n      - name: Test release preflight'), /installs and builds nothing/],
    ['preflight shallow checkout', mutate(t, 'preflight', /^ {8}with:\n {10}fetch-depth: 0\n/m, ''), /fetch-depth: 0/],
    ['preflight with continue-on-error', mutate(t, 'preflight', /^ {4}timeout-minutes: 10\n/m, '    timeout-minutes: 10\n    continue-on-error: true\n'), /preflight cannot be bypassed/],
    ['ON_MAIN not from facts', mutate(t, 'preflight', 'ON_MAIN: ${{ steps.facts.outputs.on_main }}', 'ON_MAIN: yes'), /ON_MAIN is the facts step on_main/],
    ['facts without GH_TOKEN', mutate(t, 'preflight', /^ {10}GH_TOKEN: \$\{\{ github\.token \}\}\n/m, ''), /facts step gets only GH_TOKEN/],
    ['decision before the facts', mutate(t, 'preflight', null, (section) => {
      const factsAt = section.indexOf('      # Facts for the preflight');
      const checkAt = section.indexOf('      - name: Test release preflight');
      return section.slice(0, factsAt) + section.slice(checkAt).replace(/\n*$/, '\n\n') + section.slice(factsAt, checkAt).replace(/\n+$/, '\n');
    }), /then decides/],
    // pinned preflight scripts
    ['check-test told on main', mutate(t, 'preflight', '--on-main "$ON_MAIN"', '--on-main yes'), pinned('preflight', PRE_CHECK)],
    ['remote tag from the tagged script', mutate(t, 'preflight', 'node "$RUNNER_TEMP/release-preflight.mjs" remote-tag', 'node scripts/margin/release-preflight.mjs remote-tag'), pinned('preflight', PRE_TAG)],
    ["main's script not taken", mutate(t, 'preflight', 'git show refs/remotes/origin/main:scripts/margin/release-preflight.mjs > "$RUNNER_TEMP/release-preflight.mjs"', 'true'), pinned('preflight', 'Take the preflight script from main')],
    ['short origin/main ref', mutate(t, 'preflight', '"$GITHUB_SHA" refs/remotes/origin/main;', '"$GITHUB_SHA" origin/main;'), pinned('preflight', PRE_FACTS)],
    ['gates runs not limited to main', mutate(t, 'preflight', '&branch=main&status=success', '&status=success'), pinned('preflight', PRE_FACTS)],
    ['gates runs not limited to successes', mutate(t, 'preflight', '&status=success&per_page=100', '&per_page=100'), pinned('preflight', PRE_FACTS)],
    ['preflight HEAD check swallowed', mutate(t, 'preflight', 'test "$(git rev-parse HEAD)" = "$GITHUB_SHA"', 'test "$(git rev-parse HEAD)" = "$GITHUB_SHA" || true'), pinned('preflight', PRE_TAG)],
    ['preflight HEAD check dropped', mutate(t, 'preflight', /^ +test "\$\(git rev-parse HEAD\)" = "\$GITHUB_SHA"\n/m, ''), pinned('preflight', PRE_TAG)],
  ];
  for (const p of ['windows', 'macos']) {
    const other = p === 'windows' ? 'macos' : 'windows';
    const headStep = '      - name: Check the checkout is the preflighted commit\n        run: test "$(git rev-parse HEAD)" = "$SHA"\n\n';
    const PUBLISH = pinned(p, 'Publish to the prerelease');
    const beforeUpload = /(remote-tag --tag "\$GITHUB_REF_NAME" --sha "\$SHA")\n(?= +gh release upload)/;
    const stateLine = /^( +)fi\n( +test "\$\(gh release view .*\n)/m;
    cases.push(
      // structure
      [`${p} without needs`, mutate(t, p, /^ {4}needs: preflight\n/m, ''), new RegExp(`${p} needs preflight`)],
      [`${p} for the other platform`, mutate(t, p, `== '${p}'`, `== '${other}'`), new RegExp(`${p} starts only for its platform`)],
      [`${p} with always()`, mutate(t, p, `if: needs.preflight.outputs.platform == '${p}'`, `if: always() && needs.preflight.outputs.platform == '${p}'`), new RegExp(`${p} starts only`)],
      [`${p} with continue-on-error`, mutate(t, p, /^ {4}needs: preflight\n/m, '    needs: preflight\n    continue-on-error: true\n'), new RegExp(`${p} cannot bypass`)],
      [`${p} without write`, mutate(t, p, '      contents: write\n', '      contents: read\n'), new RegExp(`${p} alone may write`)],
      [`${p} SHA from the event`, mutate(t, p, `SHA: ${PREFLIGHT_SHA}`, 'SHA: ${{ github.sha }}'), new RegExp(`${p} SHA is the preflighted commit`)],
      [`${p} default checkout`, mutate(t, p, `        with:\n          ref: ${PREFLIGHT_SHA}\n`, ''), new RegExp(`${p} checks out the preflighted commit`)],
      [`${p} without the HEAD check`, mutate(t, p, headStep, ''), new RegExp(`${p} has exactly one step "Check the checkout is the preflighted commit"`)],
      [`${p} HEAD check after publishing`, mutate(t, p, null, (section) => `${section.replace(headStep, '')}\n${headStep.trimEnd()}\n`), new RegExp(`${p} confirms HEAD before`)],
      [`${p} publish without GH_TOKEN`, mutate(t, p, /^ {10}GH_TOKEN: \$\{\{ github\.token \}\}\n/m, ''), new RegExp(`${p} publish step gets only GH_TOKEN`)],
      // pinned platform scripts
      [`${p} HEAD check swallowed`, mutate(t, p, 'run: test "$(git rev-parse HEAD)" = "$SHA"', 'run: test "$(git rev-parse HEAD)" = "$SHA"; true'), pinned(p, 'Check the checkout is the preflighted commit')],
      [`${p} HEAD check with a comment`, mutate(t, p, 'run: test "$(git rev-parse HEAD)" = "$SHA"', 'run: test "$(git rev-parse HEAD)" = "$SHA" # || true'), pinned(p, 'Check the checkout is the preflighted commit')],
      [`${p} no recheck before upload`, mutate(t, p, /^ +node scripts\/margin\/release-preflight\.mjs remote-tag .*\n(?= +gh release upload)/m, ''), PUBLISH],
      [`${p} allows a draft`, mutate(t, p, "= 'false true'", "= 'true true'"), PUBLISH],
      [`${p} state check only on the create path`, mutate(t, p, stateLine, '$2$1fi\n'), PUBLISH],
      [`${p} nested if, then on its own line`, mutate(t, p, stateLine, '$1if [ -n "$SHA" ]\n$1then\n$1  true\n$1fi\n$2$1fi\n'), PUBLISH],
      [`${p} nested if, then with a comment`, mutate(t, p, stateLine, '$1if [ -n "$SHA" ]; then # inner\n$1  true\n$1fi\n$2$1fi\n'), PUBLISH],
      [`${p} recheck || true across lines`, mutate(t, p, beforeUpload, '$1 ||\n          true\n'), PUBLISH],
      [`${p} recheck || : across lines`, mutate(t, p, beforeUpload, '$1 ||\n          :\n'), PUBLISH],
      [`${p} without --verify-tag`, mutate(t, p, ' --verify-tag', ''), PUBLISH],
    );
  }
  assert.equal(cases.length, 57);
  for (const [name, text, expected] of cases) assert.throws(() => checkTestReleaseWorkflow(text), expected, name);
});

test('the test release check fails clearly when the workflow cannot be read', () => {
  assert.throws(() => checkTestReleaseWorkflow(mutate(TEST_WORKFLOW_TEXT, null, /^ {2}preflight:$/m, '  check:')), /no job preflight/);
  assert.throws(() => checkTestReleaseWorkflow(mutate(TEST_WORKFLOW_TEXT, 'macos', /^ {4}steps:\n/m, '    steps: []\n')), /not a block list|exactly one step/);
});
