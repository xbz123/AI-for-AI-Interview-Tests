import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GATES_WORKFLOW, WINDOWS_COMPILE_WORKFLOW, UNSIGNED_URL,
  parseReleaseTag, successfulRun, releaseList, preflight, releaseNotes,
  parseTestTag, testPreflight, remoteTagErrors,
} from '../../../scripts/margin/release-preflight.mjs';

// AG-74 release preflight. The workflow feeds these functions the GitHub API
// answers; these cases pin each rule without network access.
const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const run = (path, extra = {}) => ({ id: 1, head_sha: SHA, status: 'completed', conclusion: 'success', path, ...extra });
const gates = { workflow_runs: [run(GATES_WORKFLOW)] };
const windows = { workflow_runs: [run(WINDOWS_COMPILE_WORKFLOW)] };
const publishedMac = { tag_name: 'margin-v2.7.0-macos', draft: false };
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

test('a macOS tag on main with passing gates and no release passes', () => {
  const result = preflight({ ...base, tag: 'margin-v2.7.0-macos', windowsRuns: undefined });
  assert.deepEqual(result, { errors: [], version: '2.7.0', platform: 'macos', existingDraft: false });
});

test('a test tag fails before any other rule', () => {
  assert.equal(preflight({ ...base, tag: 'margin-v2.7.0-test.29-macos' }).errors.length, 1);
});

test('the tag version must equal package.json', () => {
  assert.match(preflight({ ...base, tag: 'margin-v2.7.1-macos' }).errors.join('\n'), /tag version 2\.7\.1 differs from package\.json version 2\.7\.0/);
});

test('the tagged commit must be on main and a full sha', () => {
  assert.match(preflight({ ...base, tag: 'margin-v2.7.0-macos', onMain: false }).errors.join('\n'), /not on main/);
  assert.match(preflight({ ...base, tag: 'margin-v2.7.0-macos', sha: 'abc' }).errors.join('\n'), /not a commit sha/);
});

test('CI runs count only when completed, successful, on the tagged sha and from the right workflow', () => {
  const find = (runs) => successfulRun({ workflow_runs: runs }, { workflow: GATES_WORKFLOW, sha: SHA });
  assert.ok(find([run(GATES_WORKFLOW)]));
  assert.ok(find([run(`${GATES_WORKFLOW}@refs/heads/main`)]));
  assert.equal(find([run(GATES_WORKFLOW, { head_sha: OTHER })]), null);
  assert.equal(find([run(GATES_WORKFLOW, { conclusion: 'skipped' })]), null, 'a push without [gates] is skipped');
  assert.equal(find([run(GATES_WORKFLOW, { conclusion: 'failure' })]), null);
  assert.equal(find([run(GATES_WORKFLOW, { status: 'in_progress', conclusion: null })]), null);
  assert.equal(find([run(WINDOWS_COMPILE_WORKFLOW)]), null);
  assert.equal(find([run('.github/workflows/margin-test-release.yml')]), null);
  // A later failed rerun does not hide an earlier success on the same commit.
  assert.ok(find([run(GATES_WORKFLOW, { conclusion: 'failure' }), run(GATES_WORKFLOW, { id: 2 })]));
  assert.ok(successfulRun([run(GATES_WORKFLOW)], { workflow: GATES_WORKFLOW, sha: SHA }), 'bare run list');
  assert.equal(successfulRun(undefined, { workflow: GATES_WORKFLOW, sha: SHA }), null);
});

test('a missing gates run fails both platforms; Windows also needs Windows compile', () => {
  const noGates = preflight({ ...base, tag: 'margin-v2.7.0-macos', gatesRuns: { workflow_runs: [] } });
  assert.match(noGates.errors.join('\n'), /no successful Margin gates run/);
  const mac = preflight({ ...base, tag: 'margin-v2.7.0-macos', windowsRuns: { workflow_runs: [] } });
  assert.deepEqual(mac.errors, [], 'macOS does not need Windows compile');
  const win = preflight({ ...base, tag: 'margin-v2.7.0-windows', windowsRuns: { workflow_runs: [] }, releases: [publishedMac] });
  assert.match(win.errors.join('\n'), /no successful Windows compile run/);
});

test('Windows needs the published macOS release of the same version', () => {
  const tag = 'margin-v2.7.0-windows';
  assert.deepEqual(preflight({ ...base, tag, releases: [publishedMac] }).errors, []);
  assert.match(preflight({ ...base, tag, releases: [] }).errors.join('\n'), /macOS release margin-v2\.7\.0-macos is not published/);
  assert.match(preflight({ ...base, tag, releases: [{ ...publishedMac, draft: true }] }).errors.join('\n'), /not published/);
  assert.match(preflight({ ...base, tag, releases: [{ tag_name: 'margin-v2.6.0-macos', draft: false }] }).errors.join('\n'), /not published/);
});

test('a published release for the tag is never overwritten; one leftover draft is reused', () => {
  const tag = 'margin-v2.7.0-macos';
  assert.match(preflight({ ...base, tag, releases: [{ tag_name: tag, draft: false }] }).errors.join('\n'), /already published/);
  const draft = preflight({ ...base, tag, releases: [{ tag_name: tag, draft: true }, { tag_name: 'margin-v2.7.0-test.9-macos', draft: false }] });
  assert.deepEqual(draft.errors, []);
  assert.equal(draft.existingDraft, true);
  assert.match(preflight({ ...base, tag, releases: [{ tag_name: tag, draft: true }, { tag_name: tag, draft: true }] }).errors.join('\n'), /2 draft releases/);
  assert.match(preflight({ ...base, tag, releases: [{ tag_name: tag, draft: true }, { tag_name: tag, draft: false }] }).errors.join('\n'), /already published/);
});

test('release lists are read from one page, slurped pages or JSON lines', () => {
  const a = { tag_name: 'a', draft: true };
  const b = { tag_name: 'b', draft: false };
  assert.deepEqual(releaseList(JSON.stringify([a, b])), [a, b]);
  assert.deepEqual(releaseList(JSON.stringify([[a], [b]])), [a, b]);
  assert.deepEqual(releaseList(`${JSON.stringify(a)}\n${JSON.stringify(b)}\n`), [a, b]);
  assert.deepEqual(releaseList(''), []);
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
  assert.match(mac, /Gatekeeper/);
  assert.ok(mac.includes(UNSIGNED_URL));
  assert.match(mac, /Margin-2\.7\.0-macos-source\.tar\.gz/);
  assert.match(mac, /Margin-2\.7\.0-macos-arm64\.dmg/);
  const win = releaseNotes({ tag: 'margin-v2.7.0-windows', sha: SHA });
  assert.match(win, /one Windows 11 machine only; Windows 10 is untested/);
  assert.match(win, /Margin-2\.7\.0-windows-x64-setup\.exe/);
  assert.match(win, /SmartScreen/);
  assert.match(win, /\*\*Unsigned\*\* \(no code signature\)/);
  assert.doesNotMatch(win, /notari[sz]/i, 'notarization is Apple-only');
  assert.ok(win.includes(UNSIGNED_URL));
  assert.throws(() => releaseNotes({ tag: 'margin-v2.7.0-test.1-windows', sha: SHA }));
});

// Test releases (PLAN R14): margin-test-release.yml feeds check-test and remote-tag.
const mainRun = (extra = {}) => run(GATES_WORKFLOW, { id: 7, head_branch: 'main', ...extra });
const branchRun = (extra = {}) => run(GATES_WORKFLOW, { id: 6, head_branch: 'claude/topic', ...extra });
const testBase = { sha: SHA, packageVersion: '2.7.0', onMain: true, gatesRuns: { workflow_runs: [branchRun(), mainRun()] } };

test('test tags are exactly margin-v<MAJOR>.<MINOR>.<PATCH>-test.<n>-macos or -windows', () => {
  assert.deepEqual(parseTestTag('margin-v2.7.0-test.33-windows'), { version: '2.7.0', number: 33, platform: 'windows' });
  assert.deepEqual(parseTestTag('margin-v2.7.0-test.33-macos'), { version: '2.7.0', number: 33, platform: 'macos' });
  for (const tag of ['margin-v2.7.0-test.0-macos', 'margin-v2.7.0-test.033-macos', 'margin-v2.7.0-test.x-macos', 'margin-v2.7.0-test.-macos',
    'margin-v2.7.0-test.33-linux', 'margin-v2.7.0-test.33', 'margin-v2.7.0-test.33-macos-extra', 'margin-v2.7.0-test.33-windows.1',
    'margin-v2.7.0-test.33-macos ', 'refs/tags/margin-v2.7.0-test.33-macos', 'margin-v02.7.0-test.33-macos', 'margin-v2.7-test.33-macos',
    'margin-v2.7.0-macos', 'margin-v2.7.0-windows', '', undefined]) {
    assert.throws(() => parseTestTag(tag), /not a test tag/, String(tag));
  }
});

test('a test tag passes with its package version, on main, with a successful main gates run; Windows needs no Windows compile', () => {
  for (const platform of ['windows', 'macos']) {
    const result = testPreflight({ ...testBase, tag: `margin-v2.7.0-test.33-${platform}` });
    assert.deepEqual(result, { errors: [], sha: SHA, version: '2.7.0', platform, gatesRunId: 7 }, platform);
  }
  // A work-branch success listed first does not hide the main success, and is not the one used.
  assert.equal(testPreflight({ ...testBase, tag: 'margin-v2.7.0-test.33-macos', gatesRuns: [branchRun(), mainRun({ id: 9 })] }).gatesRunId, 9);
});

test('a test tag is refused for a wrong version, off main, a bad sha, or without a successful gates run on main', () => {
  const tag = 'margin-v2.7.0-test.33-windows';
  const errors = (extra) => testPreflight({ ...testBase, tag, ...extra }).errors.join('\n');
  assert.match(errors({ packageVersion: '2.7.1' }), /tag version 2\.7\.0 differs from package\.json version 2\.7\.1/);
  assert.match(errors({ onMain: false }), /not on main/);
  assert.match(errors({ sha: 'abc' }), /not a commit sha/);
  const noMainRun = /no successful Margin gates run .* on main/;
  assert.match(errors({ gatesRuns: { workflow_runs: [branchRun()] } }), noMainRun, 'only a work-branch success');
  assert.match(errors({ gatesRuns: [run(GATES_WORKFLOW)] }), noMainRun, 'a run without head_branch');
  // Filtered by branch before successfulRun: a branch success cannot pair with a failed main run.
  assert.match(errors({ gatesRuns: [branchRun(), mainRun({ conclusion: 'failure' })] }), noMainRun, 'main run failed');
  assert.match(errors({ gatesRuns: [mainRun({ head_sha: OTHER })] }), noMainRun, 'main success on another commit');
  assert.match(errors({ gatesRuns: undefined }), noMainRun);
  assert.match(testPreflight({ ...testBase, tag: 'margin-v2.7.0-windows' }).errors.join('\n'), /not a test tag/, 'the release tag belongs to check');
});

test('the remote test tag must be exactly one lightweight tag on the expected commit', () => {
  const tag = 'margin-v2.7.0-test.33-macos';
  const ref = `refs/tags/${tag}`;
  const check = (output, sha = SHA) => remoteTagErrors(output, { tag, sha }).join('\n');
  assert.equal(check(`${SHA}\t${ref}\n`), '');
  assert.equal(check(`${SHA}\t${ref}\r\n`), '', 'CRLF output');
  // Annotated: the tag object line plus the ^{} line, refused even when it peels to the commit.
  assert.match(check(`${OTHER}\t${ref}\n${SHA}\t${ref}^{}\n`), /annotated tag/);
  assert.match(check(`${SHA}\t${ref}^{}\n`), /annotated tag/);
  assert.match(check(`${OTHER}\t${ref}\n`), /points at b{40}, expected a{40}/, 'the tag moved');
  assert.match(check(''), /is missing/);
  assert.match(check(`${SHA}\t${ref}\n${SHA}\t${ref}\n`), /exactly one remote line/);
  assert.match(check(`${SHA}\trefs/tags/${tag}-old\n`), /is not refs\/tags/);
  assert.match(check(`${SHA} ${ref}\n`), /unreadable/);
  assert.match(check(`${SHA}\t${ref}\n`, 'abc'), /not a commit sha/);
  assert.match(remoteTagErrors(`${SHA}\trefs/tags/margin-v2.7.0-macos\n`, { tag: 'margin-v2.7.0-macos', sha: SHA }).join('\n'), /not a test tag/);
});
