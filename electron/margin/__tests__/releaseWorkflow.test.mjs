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

export function jobSteps(text, job) {
  const lines = text.split(/\r?\n/);
  const jobsAt = findKey(lines, 'jobs', 0);
  if (jobsAt < 0) throw new Error('no top-level jobs:');
  const jobs = childBlock(lines, jobsAt);
  const jobIndent = indentOf(jobs.find((line) => !isBlank(line)));
  const jobAt = findKey(jobs, job, jobIndent);
  if (jobAt < 0) throw new Error(`no job ${job}`);
  const body = childBlock(jobs, jobAt);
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
  const step = { env: null, run: null, name: null };
  for (let i = 0; i < lines.length; i++) {
    if (isBlank(lines[i]) || indentOf(lines[i]) !== fieldIndent) continue;
    const match = key(lines[i]);
    if (!match) throw new Error(`unreadable step field: ${lines[i]}`);
    const [, field, value = ''] = match;
    const block = childBlock(lines, i);
    if (field === 'name') step.name = value;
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
        step.run = value;
        continue;
      }
      const runIndent = Math.min(...block.filter((line) => line.trim()).map(indentOf));
      step.run = block.map((line) => line.slice(runIndent)).join('\n');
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
  assert.deepEqual(step, { name: ATTACH, env: { GH_REPO: EXPECTED_REPO }, run: 'gh release upload "$T" * --clobber\n' });
  assert.throws(() => jobSteps(minimal('steps: []'), 'macos'), /not a block list/);
  assert.throws(() => jobSteps(minimal('steps: # x'), 'windows'), /no job windows/);
});
