import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNSIGNED_URL } from '../../../scripts/margin/release-preflight.mjs';
import { expectedAssets, assertTarget, publish, main, READ_WAITS_MS } from '../../../scripts/margin/release-publish.mjs';

// AG-74 / PLAN R13-R14 delivery, offline: a fake gh/git client stands in for GitHub.
const REPO = 'xbz123/AI-for-AI-Interview-Tests';
const SHA = 'a'.repeat(40);
const TEST_WORKFLOW = fileURLToPath(new URL('../../../.github/workflows/margin-test-release.yml', import.meta.url));

// `lag`: after each write, that many release lists still show the state before it.
function fakeClient({ pages = [[]], api, tamper, tagAfterUpload = SHA, lag = 0 } = {}) {
  const calls = [];
  const sleeps = [];
  let stale = { reads: 0, body: '' };
  const releases = pages.flat();
  const client = {
    calls,
    sleeps,
    sleep: (ms) => { sleeps.push(ms); },
    writes: () => calls.filter((args) => args[0] === 'release'),
    git: (args) => `${calls.some((call) => call[1] === 'upload') ? tagAfterUpload : SHA}\t${args[4]}\n`,
    gh: (args) => {
      calls.push(args);
      if (args[0] === 'api') {
        if (api) return api();
        if (stale.reads > 0) { stale.reads -= 1; return stale.body; }
        return JSON.stringify(calls.some((call) => call[0] === 'release') ? [releases] : pages);
      }
      const [, action, tag] = args;
      stale = { reads: lag, body: JSON.stringify([releases]) };
      const files = args.slice(3, args.indexOf('--repo'));
      const assets = files.map((file) => ({ name: path.basename(file), size: fs.statSync(file).size }));
      if (action === 'create') releases.push({ tag_name: tag, draft: args.includes('--draft'), prerelease: args.includes('--prerelease'), assets });
      if (action === 'upload') {
        const release = releases.find((entry) => entry.tag_name === tag);
        release.assets = [...(release.assets ?? []).filter((asset) => !assets.some((a) => a.name === asset.name)), ...assets];
      }
      tamper?.(releases.find((entry) => entry.tag_name === tag));
      return '';
    },
  };
  return client;
}

function assetDir(names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-assets-'));
  for (const name of names) fs.writeFileSync(path.join(dir, name), `content of ${name}`);
  return dir;
}

const macRelease = { mode: 'release', repo: REPO, tag: 'margin-v2.7.0-macos', sha: SHA, platform: 'macos', version: '2.7.0' };
const winRelease = { ...macRelease, tag: 'margin-v2.7.0-windows', platform: 'windows' };
const macTest = { mode: 'test', repo: REPO, tag: 'margin-v2.7.0-test.4-macos', sha: SHA, platform: 'macos', version: '2.7.0' };
const publishedMac = { tag_name: 'margin-v2.7.0-macos', draft: false, prerelease: false, assets: [] };
const notes = { title: 'Margin 2.7.0', notes: 'notes' };

test('each delivery attaches a fixed asset set (3 / 2 / 7 / 6)', () => {
  const tag = 'margin-v2.7.0-test.4-macos';
  assert.deepEqual(expectedAssets({ mode: 'test', platform: 'macos', tag, version: '2.7.0' }),
    [`Margin-temp-${tag}-arm64.zip`, `Margin-temp-${tag}-arm64.dmg`, 'BUILD-INFO-macos.txt']);
  assert.deepEqual(expectedAssets({ mode: 'test', platform: 'windows', tag: 't', version: '2.7.0' }), ['Margin-temp-t-x64-setup.exe', 'BUILD-INFO-windows.txt']);
  assert.deepEqual(expectedAssets(macRelease), ['Margin-2.7.0-macos-arm64.zip', 'Margin-2.7.0-macos-arm64.dmg', 'BUILD-INFO-macos.txt',
    'Margin-2.7.0-macos-source.tar.gz', 'Margin-2.7.0-macos-licenses.tar.gz', 'LICENSE', 'NOTICE']);
  assert.deepEqual(expectedAssets(winRelease), ['Margin-2.7.0-windows-x64-setup.exe', 'BUILD-INFO-windows.txt',
    'Margin-2.7.0-windows-source.tar.gz', 'Margin-2.7.0-windows-licenses.tar.gz', 'LICENSE', 'NOTICE']);
  assert.throws(() => expectedAssets({ mode: 'release', platform: 'linux' }), /unknown delivery/);
});

test('a formal release creates the draft with every asset in one command and reads it back', () => {
  const dir = assetDir(expectedAssets(macRelease));
  const client = fakeClient();
  assert.deepEqual(publish(macRelease, { dir, title: 'Margin 2.7.0 (macOS)', notesFile: path.join(dir, '..', 'notes.md') }, client), []);
  const writes = client.writes();
  assert.equal(writes.length, 1, 'one write');
  assert.deepEqual(writes[0].slice(0, 3), ['release', 'create', macRelease.tag]);
  assert.equal(writes[0].filter((arg) => arg.startsWith(dir)).length, 7, 'every asset named explicitly');
  for (const flag of ['--verify-tag', '--draft', '--notes-file']) assert.ok(writes[0].includes(flag), flag);
  for (const banned of ['--clobber', '--prerelease', 'edit', 'delete-asset']) assert.ok(!writes[0].includes(banned), banned);
});

test('a formal release with a leftover draft (even on page two) is refused with zero writes', () => {
  const draft = { tag_name: macRelease.tag, draft: true, prerelease: false, assets: [] };
  const client = fakeClient({ pages: [[{ tag_name: 'other', draft: false }], [draft]] });
  assert.match(assertTarget(macRelease, client).errors.join('\n'), /leftover draft .* delete it on GitHub Releases by hand/);
  const dir = assetDir(expectedAssets(macRelease));
  assert.match(publish(macRelease, { dir, ...notes }, client).join('\n'), /leftover draft/);
  assert.equal(client.writes().length, 0);
});

test('a formal release already published is refused with zero writes; Windows needs the published Mac release', () => {
  const client = fakeClient({ pages: [[{ tag_name: macRelease.tag, draft: false, prerelease: false }]] });
  assert.match(publish(macRelease, { dir: assetDir(expectedAssets(macRelease)), ...notes }, client).join('\n'), /already published/);
  assert.equal(client.writes().length, 0);
  assert.deepEqual(assertTarget(winRelease, fakeClient({ pages: [[publishedMac]] })).errors, []);
  assert.match(assertTarget(winRelease, fakeClient({ pages: [[{ ...publishedMac, prerelease: true }]] })).errors.join('\n'), /not published/);
  assert.match(assertTarget(winRelease, fakeClient()).errors.join('\n'), /not published/);
});

test('a failing or unreadable releases query stops the run instead of meaning "no release"', () => {
  for (const [why, api] of [['gh failed', () => { throw new Error('HTTP 502'); }], ['not JSON', () => '<html>'],
    ['not a list', () => '{"message":"Bad credentials"}'], ['empty', () => '']]) {
    const client = fakeClient({ api });
    assert.throws(() => assertTarget(macRelease, client), Error, why);
    const dir = assetDir(expectedAssets(macRelease));
    assert.equal(main(['publish', ...argv(macRelease), '--dir', dir, '--title', 't', '--notes', 'n'], client), 1, why);
    assert.equal(client.writes().length, 0, why);
  }
});

test('the asset directory must hold exactly the expected non-empty files before anything is written', () => {
  const names = expectedAssets(macRelease);
  const cases = [
    ['missing', assetDir(names.slice(1)), /missing asset Margin-2\.7\.0-macos-arm64\.zip/],
    ['extra', assetDir([...names, 'Margin.app.zip']), /unexpected file Margin\.app\.zip/],
    ['empty', (() => { const dir = assetDir(names); fs.writeFileSync(path.join(dir, 'NOTICE'), ''); return dir; })(), /asset NOTICE is empty/],
  ];
  for (const [why, dir, expected] of cases) {
    const client = fakeClient();
    assert.match(publish(macRelease, { dir, ...notes }, client).join('\n'), expected, why);
    assert.equal(client.calls.length, 0, `${why}: no gh call`);
  }
});

function argv(target) {
  return ['--mode', target.mode, '--repo', target.repo, '--tag', target.tag, '--sha', target.sha, '--platform', target.platform, '--version', target.version];
}

test('outside any git checkout every gh call names the repository explicitly', () => {
  const cwd = process.cwd();
  const away = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-no-checkout-'));
  const client = fakeClient({ pages: [[publishedMac]] });
  try {
    process.chdir(away);
    assert.equal(main(['assert-target', ...argv(winRelease)], client), 0);
    const dir = assetDir(expectedAssets(winRelease));
    assert.equal(main(['publish', ...argv(winRelease), '--dir', dir, '--title', 't', '--notes-file', 'notes.md'], client), 0);
  } finally {
    process.chdir(cwd);
  }
  assert.ok(client.calls.length >= 4);
  for (const args of client.calls) {
    if (args[0] === 'release') assert.equal(args[args.indexOf('--repo') + 1], REPO, args.join(' '));
    else assert.ok(args[0] === 'api' && args.at(-1).startsWith(`repos/${REPO}/`), args.join(' '));
  }
});

test('the read-back fails when an asset is missing or its size differs', () => {
  for (const [why, tamper, expected] of [
    ['missing', (release) => { release.assets.pop(); }, /asset NOTICE is missing/],
    ['size', (release) => { release.assets[0].size += 1; }, /bytes on GitHub/],
    ['not a draft', (release) => { release.draft = false; }, /is not a draft/],
  ]) {
    const client = fakeClient({ tamper });
    assert.match(publish(macRelease, { dir: assetDir(expectedAssets(macRelease)), ...notes }, client).join('\n'), expected, why);
  }
  const moved = fakeClient({ pages: [[{ tag_name: macTest.tag, draft: false, prerelease: true, assets: [] }]], tagAfterUpload: 'b'.repeat(40) });
  assert.match(publish(macTest, { dir: assetDir(expectedAssets(macTest)), ...notes }, moved).join('\n'), /the tag moved/, 'tag moved during upload');
});

test('a release list that lags behind a write is read again, for a bounded time', () => {
  for (const target of [macTest, macRelease]) {
    const late = fakeClient({ lag: 2 });
    assert.deepEqual(publish(target, { dir: assetDir(expectedAssets(target)), ...notes }, late), [], target.mode);
    const waits = READ_WAITS_MS.slice(0, 2);
    assert.deepEqual(late.sleeps, target.mode === 'test' ? [...waits, ...waits] : waits, `${target.mode}: waits after each write`);
    assert.equal(late.writes().length, target.mode === 'test' ? 2 : 1, `${target.mode}: nothing is written twice`);
  }
  const never = fakeClient({ lag: Infinity });
  assert.match(publish(macTest, { dir: assetDir(expectedAssets(macTest)), ...notes }, never).join('\n'), /is not visible after it was created/);
  assert.deepEqual(never.sleeps, READ_WAITS_MS);
  assert.deepEqual(never.writes().map((args) => args[1]), ['create'], 'no upload to a release that never showed up');
});

test('an unrelated untagged draft (tag_name null) is tolerated; a malformed release is not', () => {
  assert.deepEqual(assertTarget(macRelease, fakeClient({ pages: [[{ tag_name: null, draft: true }]] })).errors, []);
  assert.throws(() => assertTarget(macRelease, fakeClient({ pages: [[{ tag_name: macRelease.tag }]] })), /unreadable release/);
  assert.throws(() => assertTarget(macRelease, fakeClient({ pages: [[{ tag_name: 7, draft: false }]] })), /unreadable release/);
});

test('a test package creates a prerelease or updates only a published one', () => {
  const names = expectedAssets(macTest);
  // First delivery (PLAN R14): publish the empty prerelease, recheck it, then upload.
  const fresh = fakeClient();
  const freshDir = assetDir(names);
  assert.deepEqual(publish(macTest, { dir: freshDir, ...notes }, fresh), []);
  const [create, upload] = fresh.writes();
  assert.deepEqual(fresh.writes().map((args) => args.slice(0, 2)), [['release', 'create'], ['release', 'upload']]);
  assert.ok(create.includes('--prerelease') && !create.includes('--draft') && !create.some((arg) => arg.startsWith(freshDir)), 'created without assets');
  assert.equal(upload.filter((arg) => arg.startsWith(freshDir)).length, 3);
  assert.equal(upload.at(-1), '--clobber');
  const apiCalls = fresh.calls.map((args, i) => [args[0], i]).filter(([kind]) => kind === 'api').map(([, i]) => i);
  assert.ok(apiCalls.some((i) => i > fresh.calls.indexOf(create) && i < fresh.calls.indexOf(upload)), 'rechecked between create and upload');

  const prerelease = { tag_name: macTest.tag, draft: false, prerelease: true, assets: names.map((name) => ({ name, size: 1 })) };
  const update = fakeClient({ pages: [[prerelease]] });
  assert.deepEqual(publish(macTest, { dir: assetDir(names), ...notes }, update), []);
  assert.deepEqual(update.writes().map((args) => [...args.slice(0, 2), args.at(-1)]), [['release', 'upload', '--clobber']]);

  for (const [why, state] of [['draft', { draft: true, prerelease: true }], ['full release', { draft: false, prerelease: false }]]) {
    const client = fakeClient({ pages: [[{ ...prerelease, ...state }]] });
    assert.match(publish(macTest, { dir: assetDir(names), ...notes }, client).join('\n'), /test packages go only to a published prerelease/, why);
    assert.equal(client.writes().length, 0, why);
  }
  const workflow = fs.readFileSync(TEST_WORKFLOW, 'utf8');
  assert.doesNotMatch(workflow, /right-click/i, 'the old macOS hint is gone');
  assert.ok(workflow.includes(UNSIGNED_URL));
});
