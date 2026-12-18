#!/usr/bin/env node
// AG-74 / PLAN R13-R14 release delivery. The platform jobs of margin-release.yml and
// margin-test-release.yml run it from the preflighted checkout, with their
// contents: write token. Node built-ins and ./release-preflight.mjs only (one-way).
//   assert-target --mode release|test --repo <owner/name> --tag <tag> --sha <commit>
//                 --platform macos|windows --version <ver>
//       Runs first in the platform job, before any toolchain or build: the remote tag
//       must be one lightweight tag on <sha>, and the GitHub Release for <tag> must be
//       absent (release; Windows also needs the published macOS release) or absent or
//       a published prerelease (test). Drafts are listed with this token; a leftover
//       formal draft is refused, the user deletes it by hand and reruns.
//   publish       (the same options) --dir <assets> --title <title>
//                 (--notes-file <file> | --notes <text>)
//       Checks <dir> holds exactly the expected non-empty assets, repeats
//       assert-target, then creates the formal draft with all assets in one
//       `gh release create --draft`, or creates / updates the test prerelease, and
//       finally reads the release back: state, asset names and sizes must match.
//       GitHub's release list can lag a write by seconds, so both reads after a write
//       are repeated for up to a minute before they count as a failure.
// Every gh call names the repository explicitly (`--repo`, `repos/<repo>/...`), so it
// does not depend on the working directory. Any failure exits 1.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  COMMIT_SHA, checkRemoteTag, existingReleaseErrors, macFirstErrors, options, parseReleaseTag, parseTestTag, releaseList, required, runCommand,
} from './release-preflight.mjs';

const REPO_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export const defaultClient = {
  gh: (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] }),
  git: (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }),
  sleep: (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); },
};

// Waits between reads of the release list after a write: 60 s in all.
export const READ_WAITS_MS = [2_000, 4_000, 8_000, 16_000, 30_000];

// Reads once, then again after each wait until `done(result)`; returns the last result.
// A read that throws still stops the run.
function readUntil(read, done, client) {
  let result = read();
  for (const ms of READ_WAITS_MS) {
    if (done(result)) break;
    client.sleep(ms);
    result = read();
  }
  return result;
}

// The exact file names each delivery attaches.
export function expectedAssets({ mode, platform, tag, version }) {
  if (mode === 'test') {
    if (platform === 'macos') return [`Margin-temp-${tag}-arm64.zip`, `Margin-temp-${tag}-arm64.dmg`, 'BUILD-INFO-macos.txt'];
    if (platform === 'windows') return [`Margin-temp-${tag}-x64-setup.exe`, 'BUILD-INFO-windows.txt'];
  }
  if (mode === 'release') {
    const notices = [`Margin-${version}-${platform}-source.tar.gz`, `Margin-${version}-${platform}-licenses.tar.gz`, 'LICENSE', 'NOTICE'];
    if (platform === 'macos') return [`Margin-${version}-macos-arm64.zip`, `Margin-${version}-macos-arm64.dmg`, 'BUILD-INFO-macos.txt', ...notices];
    if (platform === 'windows') return [`Margin-${version}-windows-x64-setup.exe`, 'BUILD-INFO-windows.txt', ...notices];
  }
  throw new Error(`unknown delivery ${mode}/${platform}`);
}

// Validates the target options against each other before anything reaches gh or git.
export function targetErrors({ mode, repo, tag, sha, platform, version }) {
  if (!['release', 'test'].includes(mode)) return [`--mode must be release or test, got ${mode}`];
  if (!REPO_NAME.test(String(repo ?? ''))) return [`not a repository: ${repo}`];
  let parsed;
  try { parsed = mode === 'release' ? parseReleaseTag(tag) : parseTestTag(tag); } catch (error) { return [error.message]; }
  const errors = [];
  if (parsed.platform !== platform) errors.push(`tag ${tag} is for ${parsed.platform}, not --platform ${platform}`);
  if (parsed.version !== version) errors.push(`tag ${tag} is version ${parsed.version}, not --version ${version}`);
  if (!COMMIT_SHA.test(String(sha ?? ''))) errors.push(`not a commit sha: ${sha}`);
  return errors;
}

// Every release of the repository, drafts included. A failing query or an answer that
// is not a JSON list of pages throws: it never counts as "no release".
export function fetchReleases(repo, client) {
  const text = client.gh(['api', '--paginate', '--slurp', `repos/${repo}/releases?per_page=100`]);
  let pages;
  try { pages = JSON.parse(String(text ?? '')); } catch { throw new Error(`gh api repos/${repo}/releases did not return JSON`); }
  if (!Array.isArray(pages)) throw new Error(`gh api repos/${repo}/releases did not return a list`);
  const releases = releaseList(pages);
  // A draft made in the web UI without a tag has tag_name null; it is not ours, but readable.
  if (releases.some((release) => !release || typeof release !== 'object' || typeof release.draft !== 'boolean'
    || (release.tag_name != null && typeof release.tag_name !== 'string'))) throw new Error(`gh api repos/${repo}/releases returned an unreadable release`);
  return releases;
}

// Returns { errors, existing }: `existing` is the test prerelease to update, if any.
export function assertTarget(target, client = defaultClient) {
  const invalid = targetErrors(target);
  if (invalid.length) return { errors: invalid, existing: null };
  const { mode, repo, tag, sha, platform, version } = target;
  const errors = checkRemoteTag({ tag, sha }, client.git);
  const releases = fetchReleases(repo, client);
  const same = releases.filter((release) => release.tag_name === tag);
  if (mode === 'release') {
    errors.push(...existingReleaseErrors(same, tag));
    if (platform === 'windows') errors.push(...macFirstErrors(releases, version));
    return { errors, existing: null };
  }
  if (same.length > 1) errors.push(`${same.length} releases exist for ${tag}`);
  else if (same.length === 1 && !(same[0].draft === false && same[0].prerelease === true)) {
    errors.push(`release ${tag} is ${same[0].draft === true ? 'a draft' : 'a full release'}; test packages go only to a published prerelease`);
  }
  return { errors, existing: same[0] ?? null };
}

// The assets in `dir`: exactly the expected names, each a non-empty regular file.
export function localAssets(dir, expected) {
  const errors = [];
  const names = fs.readdirSync(dir);
  for (const name of expected) if (!names.includes(name)) errors.push(`missing asset ${name}`);
  for (const name of names) if (!expected.includes(name)) errors.push(`unexpected file ${name} in ${dir}`);
  const files = [];
  for (const name of expected.filter((entry) => names.includes(entry))) {
    const file = path.join(dir, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) errors.push(`asset ${name} is not a regular file`);
    else if (stat.size === 0) errors.push(`asset ${name} is empty`);
    else files.push({ name, file, size: stat.size });
  }
  return { errors, files };
}

// Compares the release on GitHub with what was uploaded.
export function readBackErrors(releases, { mode, tag, files }) {
  const found = releases.filter((release) => release.tag_name === tag);
  if (found.length !== 1) return [`expected one release ${tag} after upload, found ${found.length}`];
  const [release] = found;
  const errors = [];
  if (mode === 'release' && release.draft !== true) errors.push(`release ${tag} is not a draft`);
  if (mode === 'test' && !(release.draft === false && release.prerelease === true)) errors.push(`release ${tag} is not a published prerelease`);
  const remote = new Map((release.assets ?? []).map((asset) => [asset.name, asset]));
  for (const { name, size } of files) {
    const asset = remote.get(name);
    if (!asset) errors.push(`asset ${name} is missing from release ${tag}`);
    else if (asset.size !== size) errors.push(`asset ${name} is ${asset.size} bytes on GitHub, ${size} bytes locally`);
  }
  for (const name of remote.keys()) if (!files.some((file) => file.name === name)) errors.push(`unexpected asset ${name} on release ${tag}`);
  return errors;
}

export function publish(target, { dir, title, notesFile, notes }, client = defaultClient) {
  const invalid = targetErrors(target);
  if (invalid.length) return invalid;
  if (!title) return ['--title is required'];
  if (!notesFile === !notes) return ['give exactly one of --notes-file and --notes'];
  const { mode, repo, tag } = target;
  const local = localAssets(dir, expectedAssets(target));
  if (local.errors.length) return local.errors;
  const checked = assertTarget(target, client);
  if (checked.errors.length) return checked.errors;
  const paths = local.files.map((file) => file.file);
  const notesArgs = notesFile ? ['--notes-file', notesFile] : ['--notes', notes];
  if (mode === 'release') {
    client.gh(['release', 'create', tag, ...paths, '--repo', repo, '--verify-tag', '--draft', '--title', title, ...notesArgs]);
  } else {
    // PLAN R14: the prerelease is published (without assets) and rechecked before any upload.
    if (!checked.existing) {
      client.gh(['release', 'create', tag, '--repo', repo, '--verify-tag', '--prerelease', '--title', title, ...notesArgs]);
      const rechecked = readUntil(() => assertTarget(target, client), ({ errors, existing }) => errors.length > 0 || existing !== null, client);
      if (rechecked.errors.length) return rechecked.errors;
      if (!rechecked.existing) return [`prerelease ${tag} is not visible after it was created`];
    }
    client.gh(['release', 'upload', tag, ...paths, '--repo', repo, '--clobber']);
  }
  const readBack = readUntil(() => readBackErrors(fetchReleases(repo, client), { mode, tag, files: local.files }), (found) => !found.length, client);
  const errors = [...checkRemoteTag({ tag, sha: target.sha }, client.git), ...readBack];
  if (!errors.length) console.log(`${tag}: ${local.files.length} assets on the ${mode === 'release' ? 'draft release' : 'prerelease'} match the local files`);
  return errors;
}

function targetOptions(opts) {
  required(opts, ['mode', 'repo', 'tag', 'sha', 'platform', 'version']);
  return { mode: opts.mode, repo: opts.repo, tag: opts.tag, sha: opts.sha, platform: opts.platform, version: opts.version };
}

export function main([command, ...rest], client = defaultClient) {
  if (command === 'assert-target') {
    return runCommand('assert target', () => {
      const { errors } = assertTarget(targetOptions(options(rest)), client);
      if (!errors.length) console.log('release target is ready');
      return errors;
    });
  }
  if (command === 'publish') {
    return runCommand('publish', () => {
      const opts = options(rest);
      required(opts, ['dir']);
      return publish(targetOptions(opts), { dir: opts.dir, title: opts.title, notesFile: opts['notes-file'], notes: opts.notes }, client);
    });
  }
  console.error('usage: release-publish.mjs assert-target|publish --mode release|test --repo <repo> --tag <tag> ...');
  return 1;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
