#!/usr/bin/env node
// AG-74 release preflight (PLAN R13). Decides, before anything is built, whether a
// pushed release tag may become a draft GitHub Release. The workflow
// (.github/workflows/margin-release.yml) gathers the facts with git and the GitHub
// API and passes them in as files, so every rule here is a pure function the unit
// tests cover without network access.
//   check  --tag <tag> --sha <commit> --package <package.json> --on-main yes|no
//          --gates-runs <json> [--windows-runs <json>] --releases <json>
//          Prints the decision; fails unless every rule holds. On GitHub Actions it
//          also writes version, platform and existing_draft to $GITHUB_OUTPUT.
//   notes  --tag <tag> --sha <commit> --out <file>
//          Writes the draft release notes.
// Test releases (PLAN R14, .github/workflows/margin-test-release.yml) use two more. The
// test release preflight runs main's copy of this file, so it imports node built-ins only:
//   check-test  --tag <test tag> --sha <commit> --package <package.json> --on-main yes|no
//               --gates-runs <json>
//               Fails unless the tag version equals package.json, the commit is on main
//               and a Margin gates run on main succeeded on exactly that commit. On
//               success it writes sha, platform and version to $GITHUB_OUTPUT.
//   remote-tag  --tag <test tag> --sha <commit>
//               Asks origin for the tag with git ls-remote and fails unless it is one
//               lightweight tag on exactly that commit (an annotated tag is refused).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPOSITORY = 'xbz123/AI-for-AI-Interview-Tests';
export const GATES_WORKFLOW = '.github/workflows/margin-gates.yml';
export const WINDOWS_COMPILE_WORKFLOW = '.github/workflows/windows-compile.yml';
export const UNSIGNED_URL = `https://github.com/${REPOSITORY}#unsigned-packages`;
// Exactly margin-v<MAJOR>.<MINOR>.<PATCH>-<platform>: no prerelease suffix (test tags
// are margin-v<ver>-test.<n>-<platform>, PLAN R14), no leading zeros.
const VERSION = String.raw`(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)`;
const RELEASE_TAG = new RegExp(`^margin-v(${VERSION})-(macos|windows)$`);
// Exactly margin-v<MAJOR>.<MINOR>.<PATCH>-test.<n>-<platform> with n a positive integer.
const TEST_TAG = new RegExp(`^margin-v(${VERSION})-test\\.([1-9]\\d*)-(macos|windows)$`);
const COMMIT_SHA = /^[0-9a-f]{40}$/;

export function parseReleaseTag(tag) {
  const match = RELEASE_TAG.exec(String(tag ?? ''));
  if (!match) throw new Error(`not a release tag: ${tag} (expected margin-v<MAJOR>.<MINOR>.<PATCH>-macos or -windows)`);
  return { version: match[1], platform: match[2] };
}

export const releaseTag = (version, platform) => `margin-v${version}-${platform}`;

export function parseTestTag(tag) {
  const match = TEST_TAG.exec(String(tag ?? ''));
  if (!match) throw new Error(`not a test tag: ${tag} (expected margin-v<MAJOR>.<MINOR>.<PATCH>-test.<n>-macos or -windows)`);
  return { version: match[1], number: Number(match[2]), platform: match[3] };
}

// A run of `workflow` that finished successfully on exactly `sha`. Accepts the GitHub
// API body ({ workflow_runs }) or a bare run list.
export const workflowRuns = (runs) => (Array.isArray(runs) ? runs : runs?.workflow_runs ?? []);

export function successfulRun(runs, { workflow, sha }) {
  return workflowRuns(runs).find((run) => run.head_sha === sha && run.status === 'completed' && run.conclusion === 'success'
    && (run.path === workflow || String(run.path ?? '').startsWith(`${workflow}@`))) ?? null;
}

// Accepts one API page (array), `gh api --paginate --slurp` (array of pages) or
// newline-separated JSON.
export function releaseList(input) {
  if (typeof input === 'string') {
    const text = input.trim();
    if (!text) return [];
    try { return releaseList(JSON.parse(text)); } catch { return text.split('\n').filter(Boolean).flatMap((line) => releaseList(JSON.parse(line))); }
  }
  return Array.isArray(input) ? input.flat(Infinity) : [input];
}

// Returns every violated rule; an empty `errors` means the draft may be made.
export function preflight({ tag, packageVersion, sha, onMain, gatesRuns, windowsRuns, releases }) {
  const errors = [];
  let parsed;
  try { parsed = parseReleaseTag(tag); } catch (error) { return { errors: [error.message] }; }
  const { version, platform } = parsed;
  if (version !== packageVersion) errors.push(`tag version ${version} differs from package.json version ${packageVersion}`);
  if (!/^[0-9a-f]{40}$/.test(String(sha ?? ''))) errors.push(`not a commit sha: ${sha}`);
  if (onMain !== true) errors.push(`tagged commit ${sha} is not on main`);
  if (!successfulRun(gatesRuns, { workflow: GATES_WORKFLOW, sha })) errors.push(`no successful Margin gates run (${GATES_WORKFLOW}) on ${sha}`);
  if (platform === 'windows' && !successfulRun(windowsRuns, { workflow: WINDOWS_COMPILE_WORKFLOW, sha })) {
    errors.push(`no successful Windows compile run (${WINDOWS_COMPILE_WORKFLOW}) on ${sha}`);
  }
  const all = releaseList(releases ?? []);
  if (platform === 'windows') {
    const macTag = releaseTag(version, 'macos');
    if (!all.some((release) => release.tag_name === macTag && release.draft === false)) errors.push(`macOS release ${macTag} is not published yet (Mac first, PLAN R13)`);
  }
  const existing = all.filter((release) => release.tag_name === tag);
  if (existing.some((release) => release.draft !== true)) errors.push(`release ${tag} is already published; refusing to overwrite it`);
  else if (existing.length > 1) errors.push(`${existing.length} draft releases exist for ${tag}; delete all but one`);
  return { errors, version, platform, existingDraft: existing.length === 1 && existing[0].draft === true };
}

// Test release preflight (PLAN R14). Only runs on main count: the runs are filtered by
// head_branch first, so a success on a work branch (or a run without branch
// information) never stands in for main. Windows compile and the formal release's
// Mac-first and draft rules do not apply to test packages.
export function testPreflight({ tag, sha, packageVersion, onMain, gatesRuns }) {
  const errors = [];
  let parsed;
  try { parsed = parseTestTag(tag); } catch (error) { return { errors: [error.message] }; }
  const { version, platform } = parsed;
  if (version !== packageVersion) errors.push(`tag version ${version} differs from package.json version ${packageVersion}`);
  if (!COMMIT_SHA.test(String(sha ?? ''))) errors.push(`not a commit sha: ${sha}`);
  if (onMain !== true) errors.push(`tagged commit ${sha} is not on main`);
  const mainRuns = workflowRuns(gatesRuns).filter((run) => run.head_branch === 'main');
  const gatesRun = successfulRun(mainRuns, { workflow: GATES_WORKFLOW, sha });
  if (!gatesRun) errors.push(`no successful Margin gates run (${GATES_WORKFLOW}) on main for ${sha}`);
  return { errors, sha, version, platform, gatesRunId: gatesRun?.id ?? null };
}

// Checks `git ls-remote --tags origin refs/tags/<tag> refs/tags/<tag>^{}` output (PLAN
// R14 allows lightweight tags only): exactly one line, named exactly refs/tags/<tag>,
// on `sha`. A ^{} line means an annotated tag and is refused even when it peels to
// `sha`. Returns every problem found; empty means the tag is good.
export function remoteTagErrors(output, { tag, sha }) {
  try { parseTestTag(tag); } catch (error) { return [error.message]; }
  if (!COMMIT_SHA.test(String(sha ?? ''))) return [`not a commit sha: ${sha}`];
  const ref = `refs/tags/${tag}`;
  const lines = String(output ?? '').split(/\r?\n/).filter((line) => line.trim() !== '');
  if (!lines.length) return [`remote tag ${ref} is missing`];
  const errors = [];
  const entries = lines.map((line) => /^([0-9a-f]{40})\t(\S+)$/.exec(line));
  if (entries.some((entry) => !entry)) errors.push(`unreadable git ls-remote output: ${JSON.stringify(lines)}`);
  if (entries.some((entry) => entry?.[2] === `${ref}^{}`)) errors.push(`remote tag ${ref} is an annotated tag; test tags must be lightweight (PLAN R14)`);
  if (lines.length !== 1) errors.push(`expected exactly one remote line for ${ref}, got ${lines.length}`);
  const [entry] = entries;
  if (lines.length === 1 && entry) {
    if (entry[2] !== ref) errors.push(`remote ref ${entry[2]} is not ${ref}`);
    else if (entry[1] !== sha) errors.push(`remote tag ${ref} points at ${entry[1]}, expected ${sha} (the tag moved)`);
  }
  return errors;
}

export function releaseNotes({ tag, sha }) {
  const { version, platform } = parseReleaseTag(tag);
  const lines = platform === 'macos'
    ? [`Margin ${version} for Apple Silicon Macs (arm64), built by GitHub Actions from ${sha}.`, '',
      `- \`Margin-${version}-macos-arm64.dmg\`: drag Margin to Applications.`,
      `- \`Margin-${version}-macos-arm64.zip\`: the same app as a zip.`]
    : [`Margin ${version} for Windows x64, built by GitHub Actions from ${sha}.`, '',
      `- \`Margin-${version}-windows-x64-setup.exe\`: the installer.`,
      '- Tested on one Windows 11 machine only; Windows 10 is untested.'];
  return [...lines,
    '',
    platform === 'macos'
      ? `**Unsigned and not notarized** (ad hoc signature only). macOS Gatekeeper warns before the first launch; see [Unsigned packages](${UNSIGNED_URL}) for how to open it.`
      : `**Unsigned** (no code signature). Windows SmartScreen warns before the first launch; see [Unsigned packages](${UNSIGNED_URL}) for how to open it.`,
    '',
    `Corresponding source (AGPL-3.0-only): \`Margin-${version}-${platform}-source.tar.gz\` holds the source of this commit and of the third-party components built into this package (MANIFEST.json lists every file).`,
    `License notices: \`LICENSE\`, \`NOTICE\` and \`Margin-${version}-${platform}-licenses.tar.gz\` (the notice inventory and texts packaged in the app, including Electron and Chromium notices).`,
    '',
  ].join('\n');
}

function options(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`bad argument: ${argv[i]}`);
    result[argv[i].slice(2)] = argv[i + 1];
  }
  return result;
}

const readJson = (file) => (file ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined);

function required(opts, names) {
  for (const name of names) if (!opts[name]) throw new Error(`--${name} is required`);
}

// Prints every reason and returns a failing exit code; errors reading the inputs count.
function testCommand(name, run) {
  try {
    const errors = run();
    for (const error of errors) console.error(`${name}: ${error}`);
    return errors.length ? 1 : 0;
  } catch (error) {
    console.error(`${name}: ${error.message}`);
    return 1;
  }
}

function checkTest(opts) {
  required(opts, ['tag', 'sha', 'on-main', 'package', 'gates-runs']);
  if (!['yes', 'no'].includes(opts['on-main'])) throw new Error('--on-main must be yes or no');
  const result = testPreflight({
    tag: opts.tag, sha: opts.sha, onMain: opts['on-main'] === 'yes',
    packageVersion: readJson(opts.package)?.version, gatesRuns: readJson(opts['gates-runs']),
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.errors.length) return result.errors;
  console.log(`test preflight: ${opts.tag} on ${result.sha} uses Margin gates run ${result.gatesRunId} (main, success)`);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `sha=${result.sha}\nplatform=${result.platform}\nversion=${result.version}\n`);
  }
  return [];
}

function remoteTag(opts) {
  required(opts, ['tag', 'sha']);
  // Validate the name before it reaches git.
  parseTestTag(opts.tag);
  const ref = `refs/tags/${opts.tag}`;
  let output;
  try {
    output = execFileSync('git', ['ls-remote', '--exit-code', '--tags', 'origin', ref, `${ref}^{}`], { encoding: 'utf8' });
  } catch (error) {
    return [error.status === 2 ? `remote tag ${ref} is missing` : `git ls-remote failed (exit ${error.status ?? 'unknown'})`];
  }
  const errors = remoteTagErrors(output, { tag: opts.tag, sha: opts.sha });
  if (!errors.length) console.log(`remote tag ${ref} is a lightweight tag on ${opts.sha}`);
  return errors;
}

function main([command, ...rest]) {
  if (command === 'check-test') return testCommand('test preflight', () => checkTest(options(rest)));
  if (command === 'remote-tag') return testCommand('remote tag', () => remoteTag(options(rest)));
  const opts = options(rest);
  if (command === 'notes') {
    fs.writeFileSync(opts.out, releaseNotes({ tag: opts.tag, sha: opts.sha }));
    return 0;
  }
  if (command !== 'check') throw new Error('usage: release-preflight.mjs check|notes|check-test|remote-tag --tag <tag> ...');
  if (!['yes', 'no'].includes(opts['on-main'])) throw new Error('--on-main must be yes or no');
  const result = preflight({
    tag: opts.tag, sha: opts.sha, onMain: opts['on-main'] === 'yes',
    packageVersion: readJson(opts.package)?.version,
    gatesRuns: readJson(opts['gates-runs']), windowsRuns: readJson(opts['windows-runs']),
    releases: opts.releases ? releaseList(fs.readFileSync(opts.releases, 'utf8')) : [],
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.errors.length) {
    for (const error of result.errors) console.error(`release preflight: ${error}`);
    return 1;
  }
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=${result.version}\nplatform=${result.platform}\nexisting_draft=${result.existingDraft}\n`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
