import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GATES_WORKFLOW, WINDOWS_COMPILE_WORKFLOW, UNSIGNED_URL,
  parseReleaseTag, parsePublishTag, successfulRun, releaseList, preflight, releaseNotes,
  parseTestTag, testPreflight, remoteTagErrors, checkRemoteTag,
} from '../../../scripts/margin/release-preflight.mjs';

// AG-74 / PLAN R13-R14 release preflight. The workflows feed these functions the
// GitHub API answers; these cases pin each rule without network access.
const SCRIPT = fileURLToPath(new URL('../../../scripts/margin/release-preflight.mjs', import.meta.url));
const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const run = (path, extra = {}) => ({ id: 1, head_branch: 'main', head_sha: SHA, status: 'completed', conclusion: 'success', path, ...extra });
const gates = { workflow_runs: [run(GATES_WORKFLOW, { id: 11 })] };
const windows = { workflow_runs: [run(WINDOWS_COMPILE_WORKFLOW, { id: 22 })] };
const publishedMac = { tag_name: 'margin-v2.7.0-macos', draft: false, prerelease: false };
const base = { packageVersion: '2.7.0', sha: SHA, onMain: true, gatesRuns: gates, windowsRuns: windows, releases: [] };

test('release tags are exactly margin-v<MAJOR>.<MINOR>.<PATCH>-macos or -windows', () => {
  assert.deepEqual(parseReleaseTag('margin-v2.7.0-macos'), { version: '2.7.0', platform: 'macos' });
  assert.deepEqual(parseReleaseTag('margin-v10.0.12-windows'), { version: '10.0.12', platform: 'windows' });
  for (const tag of ['margin-v2.7.0-test.28-macos', 'margin-v2.7.0-test.1-windows', 'margin-v2.7.0-rc.1-macos',
    'margin-v2.7-macos', 'margin-v2.7.0.1-macos', 'margin-v02.7.0-macos', 'margin-v2.7.0-linux', 'margin-v2.7.0',
    'v2.7.0-macos', 'margin-v2.7.0-macos ', 'refs/tags/margin-v2.7.0-macos', '', undefined]) {
    assert.throws(() => parseReleaseTag(tag), /not a release tag/, String(tag));
  }
});

test('parsePublishTag accepts both release and test tags and nothing else', () => {
  assert.deepEqual(parsePublishTag('margin-v2.7.0-windows'), { mode: 'release', version: '2.7.0', platform: 'windows' });
  assert.deepEqual(parsePublishTag('margin-v2.7.0-test.3-macos'), { mode: 'test', version: '2.7.0', number: 3, platform: 'macos' });
  for (const tag of ['margin-v2.7.0-rc.1-macos', 'margin-v2.7.0-test.0-macos', 'refs/tags/margin-v2.7.0-macos', '']) {
    assert.throws(() => parsePublishTag(tag), /not a release or test tag/, tag);
  }
});

test('a macOS tag on main with passing gates and no release passes without Windows compile runs', () => {
  const result = preflight({ ...base, tag: 'margin-v2.7.0-macos', windowsRuns: undefined });
  assert.deepEqual(result, { errors: [], sha: SHA, version: '2.7.0', platform: 'macos', gatesRunId: 11 });
});

test('a Windows tag reports both run ids', () => {
  const result = preflight({ ...base, tag: 'margin-v2.7.0-windows', releases: [publishedMac] });
  assert.deepEqual(result, { errors: [], sha: SHA, version: '2.7.0', platform: 'windows', gatesRunId: 11, windowsRunId: 22 });
});

test('a test tag fails before any other rule; version, main and sha are checked', () => {
  assert.equal(preflight({ ...base, tag: 'margin-v2.7.0-test.29-macos' }).errors.length, 1);
  assert.match(preflight({ ...base, tag: 'margin-v2.7.1-macos' }).errors.join('\n'), /tag version 2\.7\.1 differs from package\.json version 2\.7\.0/);
  assert.match(preflight({ ...base, tag: 'margin-v2.7.0-macos', onMain: false }).errors.join('\n'), /not on main/);
  assert.match(preflight({ ...base, tag: 'margin-v2.7.0-macos', sha: 'abc' }).errors.join('\n'), /not a commit sha/);
});

test('CI runs count only on main, completed, successful, on the sha, from the workflow, with a real id; the newest wins', () => {
  const find = (runs) => successfulRun({ workflow_runs: runs }, { workflow: GATES_WORKFLOW, sha: SHA });
  assert.equal(find([run(GATES_WORKFLOW)]).id, 1);
  assert.ok(find([run(`${GATES_WORKFLOW}@refs/heads/main`)]));
  for (const [why, extra] of [['work branch', { head_branch: 'claude/topic' }], ['no branch', { head_branch: undefined }],
    ['other sha', { head_sha: OTHER }], ['skipped', { conclusion: 'skipped' }], ['failure', { conclusion: 'failure' }],
    ['in progress', { status: 'in_progress', conclusion: null }], ['other workflow', { path: WINDOWS_COMPILE_WORKFLOW }],
    ['id 0', { id: 0 }], ['string id', { id: '5' }], ['fractional id', { id: 1.5 }]]) {
    assert.equal(find([run(GATES_WORKFLOW, extra)]), null, why);
  }
  assert.equal(find([run(GATES_WORKFLOW, { id: 3 }), run(GATES_WORKFLOW, { id: 9 }), run(GATES_WORKFLOW, { id: 5 })]).id, 9, 'largest id');
  assert.equal(find([run(GATES_WORKFLOW, { id: 9, head_branch: 'x' }), run(GATES_WORKFLOW, { id: 4 })]).id, 4, 'a newer branch run is not used');
  assert.equal(successfulRun(undefined, { workflow: GATES_WORKFLOW, sha: SHA }), null);
  // The same rule decides formal and test preflight.
  const branchOnly = { workflow_runs: [run(GATES_WORKFLOW, { head_branch: 'claude/topic' })] };
  assert.match(preflight({ ...base, tag: 'margin-v2.7.0-macos', gatesRuns: branchOnly }).errors.join('\n'), /no successful Margin gates run/);
  assert.match(testPreflight({ ...base, tag: 'margin-v2.7.0-test.1-macos', gatesRuns: branchOnly }).errors.join('\n'), /no successful Margin gates run/);
});

test('Windows needs Windows compile and the published, non-prerelease macOS release of the same version', () => {
  const tag = 'margin-v2.7.0-windows';
  const errors = (extra) => preflight({ ...base, tag, releases: [publishedMac], ...extra }).errors.join('\n');
  assert.match(errors({ windowsRuns: { workflow_runs: [] } }), /no successful Windows compile run/);
  assert.match(errors({ releases: [] }), /macOS release margin-v2\.7\.0-macos is not published/);
  assert.match(errors({ releases: [{ ...publishedMac, draft: true }] }), /not published/);
  assert.match(errors({ releases: [{ ...publishedMac, prerelease: true }] }), /not published/, 'a Mac prerelease does not count');
  assert.match(errors({ releases: [{ ...publishedMac, prerelease: undefined }] }), /not published/);
  assert.match(errors({ releases: [{ ...publishedMac, tag_name: 'margin-v2.6.0-macos' }] }), /not published/);
});

test('any release already on the tag is refused: published is never overwritten, a draft must be deleted by hand', () => {
  const tag = 'margin-v2.7.0-macos';
  assert.match(preflight({ ...base, tag, releases: [{ tag_name: tag, draft: false }] }).errors.join('\n'), /already published/);
  const draft = preflight({ ...base, tag, releases: [{ tag_name: tag, draft: true }, { tag_name: 'margin-v2.7.0-test.9-macos', draft: false }] });
  assert.match(draft.errors.join('\n'), /leftover draft release .* delete it on GitHub Releases by hand, then rerun/);
  assert.equal('existingDraft' in draft, false, 'drafts are never reused');
});

test('release lists are read from one page, slurped pages or JSON lines', () => {
  const a = { tag_name: 'a', draft: true };
  const b = { tag_name: 'b', draft: false };
  assert.deepEqual(releaseList(JSON.stringify([a, b])), [a, b]);
  assert.deepEqual(releaseList(JSON.stringify([[a], [b]])), [a, b]);
  assert.deepEqual(releaseList(`${JSON.stringify(a)}\n${JSON.stringify(b)}\n`), [a, b]);
});

test('every violated rule is reported, not only the first', () => {
  const result = preflight({ tag: 'margin-v2.8.0-windows', packageVersion: '2.7.0', sha: SHA, onMain: false,
    gatesRuns: [], windowsRuns: [], releases: [{ tag_name: 'margin-v2.8.0-windows', draft: false }] });
  assert.equal(result.errors.length, 6);
});

test('release notes say unsigned, link the README section and name the attached source', () => {
  assert.equal(UNSIGNED_URL, 'https://github.com/xbz123/AI-for-AI-Interview-Tests#unsigned-packages');
  const mac = releaseNotes({ tag: 'margin-v2.7.0-macos', sha: SHA });
  assert.match(mac, /\*\*Unsigned and not notarized\*\* \(ad hoc signature only\)/);
  assert.ok(mac.includes(UNSIGNED_URL));
  assert.match(mac, /Margin-2\.7\.0-macos-source\.tar\.gz/);
  assert.match(mac, /Margin-2\.7\.0-macos-arm64\.dmg/);
  const win = releaseNotes({ tag: 'margin-v2.7.0-windows', sha: SHA });
  assert.match(win, /one Windows 11 machine only; Windows 10 is untested/);
  assert.match(win, /Margin-2\.7\.0-windows-x64-setup\.exe/);
  assert.doesNotMatch(win, /notari[sz]/i, 'notarization is Apple-only');
  assert.ok(win.includes(UNSIGNED_URL));
  assert.throws(() => releaseNotes({ tag: 'margin-v2.7.0-test.1-windows', sha: SHA }));
});

// Test releases (PLAN R14).
const testBase = { sha: SHA, packageVersion: '2.7.0', onMain: true, gatesRuns: { workflow_runs: [run(GATES_WORKFLOW, { id: 6, head_branch: 'claude/topic' }), run(GATES_WORKFLOW, { id: 7 })] } };

test('test tags are exactly margin-v<MAJOR>.<MINOR>.<PATCH>-test.<n>-macos or -windows', () => {
  assert.deepEqual(parseTestTag('margin-v2.7.0-test.33-windows'), { version: '2.7.0', number: 33, platform: 'windows' });
  for (const tag of ['margin-v2.7.0-test.0-macos', 'margin-v2.7.0-test.033-macos', 'margin-v2.7.0-test.33-linux',
    'margin-v2.7.0-test.33-macos ', 'refs/tags/margin-v2.7.0-test.33-macos', 'margin-v2.7.0-macos', '', undefined]) {
    assert.throws(() => parseTestTag(tag), /not a test tag/, String(tag));
  }
});

test('a test tag passes with its package version, on main, with a successful main gates run', () => {
  for (const platform of ['windows', 'macos']) {
    const result = testPreflight({ ...testBase, tag: `margin-v2.7.0-test.33-${platform}` });
    assert.deepEqual(result, { errors: [], sha: SHA, version: '2.7.0', platform, gatesRunId: 7 }, platform);
  }
  const errors = (extra) => testPreflight({ ...testBase, tag: 'margin-v2.7.0-test.33-windows', ...extra }).errors.join('\n');
  assert.match(errors({ packageVersion: '2.7.1' }), /differs from package\.json/);
  assert.match(errors({ onMain: false }), /not on main/);
  assert.match(errors({ gatesRuns: undefined }), /no successful Margin gates run/);
  assert.match(testPreflight({ ...testBase, tag: 'margin-v2.7.0-windows' }).errors.join('\n'), /not a test tag/);
});

test('the remote tag, release or test, must be exactly one lightweight tag on the expected commit', () => {
  for (const tag of ['margin-v2.7.0-test.33-macos', 'margin-v2.7.0-macos']) {
    const ref = `refs/tags/${tag}`;
    const check = (output, sha = SHA) => remoteTagErrors(output, { tag, sha }).join('\n');
    assert.equal(check(`${SHA}\t${ref}\n`), '', tag);
    assert.equal(check(`${SHA}\t${ref}\r\n`), '', 'CRLF output');
    assert.match(check(`${OTHER}\t${ref}\n${SHA}\t${ref}^{}\n`), /annotated tag/, tag);
    assert.match(check(`${OTHER}\t${ref}\n`), /points at b{40}, expected a{40}/, 'the tag moved');
    assert.match(check(''), /is missing/);
    assert.match(check(`${SHA}\t${ref}\n${SHA}\t${ref}\n`), /exactly one remote line/);
    assert.match(check(`${SHA}\t${ref}-old\n`), /is not refs\/tags/);
    assert.match(check(`${SHA}\t${ref}\n`, 'abc'), /not a commit sha/);
  }
  assert.match(remoteTagErrors(`${SHA}\trefs/tags/v1\n`, { tag: 'v1', sha: SHA }).join('\n'), /not a release or test tag/);
});

test('checkRemoteTag asks git for the tag and its peeled ref, and maps a missing tag', () => {
  const calls = [];
  const tag = 'margin-v2.7.0-windows';
  assert.deepEqual(checkRemoteTag({ tag, sha: SHA }, (args) => { calls.push(args); return `${SHA}\trefs/tags/${tag}\n`; }), []);
  assert.deepEqual(calls, [['ls-remote', '--exit-code', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`]]);
  const missing = () => { throw Object.assign(new Error('exit 2'), { status: 2 }); };
  assert.match(checkRemoteTag({ tag, sha: SHA }, missing).join('\n'), /is missing/);
  assert.match(checkRemoteTag({ tag: '--upload-pack=x', sha: SHA }, () => assert.fail('git must not run')).join('\n'), /not a release or test tag/);
});

// The workflows run main's copy of this one file from $RUNNER_TEMP, outside the checkout.
test('the script runs alone from an empty directory: check and check-test write outputs only on success', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-preflight-'));
  try {
    const script = path.join(dir, 'release-preflight.mjs');
    fs.copyFileSync(SCRIPT, script);
    const write = (name, value) => { fs.writeFileSync(path.join(dir, name), JSON.stringify(value)); return path.join(dir, name); };
    const pkg = write('package.json', { version: '2.7.0' });
    const gatesFile = write('gates.json', { workflow_runs: [run(GATES_WORKFLOW, { id: 11 })] });
    const windowsFile = write('windows.json', { workflow_runs: [run(WINDOWS_COMPILE_WORKFLOW, { id: 22 })] });
    const releasesFile = write('releases.json', [[publishedMac]]);
    const cli = (args) => {
      const output = path.join(dir, 'github-output');
      fs.rmSync(output, { force: true });
      const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: output } });
      return { status: result.status, stderr: result.stderr, output: fs.existsSync(output) ? fs.readFileSync(output, 'utf8') : null };
    };
    const common = ['--sha', SHA, '--on-main', 'yes', '--package', pkg, '--gates-runs', gatesFile];

    const win = cli(['check', '--tag', 'margin-v2.7.0-windows', ...common, '--windows-runs', windowsFile, '--releases', releasesFile]);
    assert.equal(win.status, 0, win.stderr);
    assert.equal(win.output, `sha=${SHA}\nversion=2.7.0\nplatform=windows\ngates_run_id=11\nwindows_run_id=22\n`);
    const mac = cli(['check', '--tag', 'margin-v2.7.0-macos', ...common, '--releases', write('none.json', [[]])]);
    assert.equal(mac.status, 0, mac.stderr);
    assert.equal(mac.output, `sha=${SHA}\nversion=2.7.0\nplatform=macos\ngates_run_id=11\n`);
    const testTag = cli(['check-test', '--tag', 'margin-v2.7.0-test.4-macos', ...common]);
    assert.equal(testTag.status, 0, testTag.stderr);
    assert.equal(testTag.output, `sha=${SHA}\nversion=2.7.0\nplatform=macos\ngates_run_id=11\n`);

    const draft = cli(['check', '--tag', 'margin-v2.7.0-macos', ...common, '--releases', write('draft.json', [[{ tag_name: 'margin-v2.7.0-macos', draft: true }]])]);
    assert.equal(draft.status, 1);
    assert.match(draft.stderr, /leftover draft/);
    assert.equal(draft.output, null, 'no outputs on failure');
    const badInput = cli(['check-test', '--tag', 'margin-v2.7.0-test.4-macos', ...common.slice(0, -1), path.join(dir, 'absent.json')]);
    assert.equal(badInput.status, 1);
    assert.equal(badInput.output, null);
    assert.equal(cli(['bogus']).status, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
