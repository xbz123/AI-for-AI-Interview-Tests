#!/usr/bin/env node
// AG-74 / PLAN R13-R14 release preflight. Decides, before anything is built, whether a
// pushed release tag (margin-release.yml) or test tag (margin-test-release.yml) may
// be built. Both workflows run main's copy of this one file from $RUNNER_TEMP, so it
// imports node built-ins only and only reads: the workflow gathers the facts with git
// and `gh api` and passes them in as files, and every rule is a pure function the unit
// tests cover offline.
//   check       --tag <release tag> --sha <commit> --package <package.json> --on-main yes|no
//               --gates-runs <json> [--windows-runs <json>] --releases <json>
//               Fails unless every formal release rule holds. On success it writes sha,
//               version, platform, gates_run_id (and windows_run_id for Windows) to
//               $GITHUB_OUTPUT.
//   check-test  --tag <test tag> --sha <commit> --package <package.json> --on-main yes|no
//               --gates-runs <json>
//               Fails unless the test tag rules hold. On success it writes sha, version,
//               platform and gates_run_id to $GITHUB_OUTPUT.
//   remote-tag  --tag <release or test tag> --sha <commit>
//               Asks origin for the tag with git ls-remote and fails unless it is one
//               lightweight tag on exactly that commit (an annotated tag is refused).
//   notes       --tag <release tag> --sha <commit> --out <file>
//               Writes the draft release notes.
// Any failure exits 1 and writes nothing to $GITHUB_OUTPUT. The read-only preflight
// token cannot list draft releases; release-publish.mjs assert-target repeats the
// release checks with the platform job's write token before anything is built.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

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
export const COMMIT_SHA = /^[0-9a-f]{40}$/;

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

// Either kind of tag the release workflows publish; `mode` is release or test.
export function parsePublishTag(tag) {
  if (RELEASE_TAG.test(String(tag ?? ''))) return { mode: 'release', ...parseReleaseTag(tag) };
  if (TEST_TAG.test(String(tag ?? ''))) return { mode: 'test', ...parseTestTag(tag) };
  throw new Error(`not a release or test tag: ${tag}`);
}

// Accepts the GitHub API body ({ workflow_runs }) or a bare run list.
export const workflowRuns = (runs) => (Array.isArray(runs) ? runs : runs?.workflow_runs ?? []);

// The run of `workflow` that finished successfully on main on exactly `sha`; with
// several, the newest (largest id). A run without branch information, on a work
// branch or without a real id never counts.
export function successfulRun(runs, { workflow, sha }) {
  const ok = workflowRuns(runs).filter((run) => run.head_branch === 'main' && run.head_sha === sha
    && run.status === 'completed' && run.conclusion === 'success'
    && (run.path === workflow || String(run.path ?? '').startsWith(`${workflow}@`))
    && Number.isInteger(run.id) && run.id > 0);
  return ok.reduce((best, run) => (best && best.id > run.id ? best : run), null);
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

// The formal-release rule for releases already on GitHub with this tag: there must be
// none. A leftover draft is not reused; the user deletes it and reruns.
export function existingReleaseErrors(releases, tag) {
  return releaseList(releases ?? []).filter((release) => release.tag_name === tag).map((release) => (release.draft === true
    ? `a leftover draft release ${tag} exists; delete it on GitHub Releases by hand, then rerun this workflow`
    : `release ${tag} is already published; refusing to overwrite it`));
}

// Mac first (PLAN R13): Windows needs the published, non-prerelease macOS release.
export function macFirstErrors(releases, version) {
  const macTag = releaseTag(version, 'macos');
  const published = releaseList(releases ?? []).some((release) => release.tag_name === macTag && release.draft === false && release.prerelease === false);
  return published ? [] : [`macOS release ${macTag} is not published yet (Mac first, PLAN R13)`];
}

// Returns every violated rule; an empty `errors` means the release may be built.
export function preflight({ tag, packageVersion, sha, onMain, gatesRuns, windowsRuns, releases }) {
  const errors = [];
  let parsed;
  try { parsed = parseReleaseTag(tag); } catch (error) { return { errors: [error.message] }; }
  const { version, platform } = parsed;
  if (version !== packageVersion) errors.push(`tag version ${version} differs from package.json version ${packageVersion}`);
  if (!COMMIT_SHA.test(String(sha ?? ''))) errors.push(`not a commit sha: ${sha}`);
  if (onMain !== true) errors.push(`tagged commit ${sha} is not on main`);
  const gatesRun = successfulRun(gatesRuns, { workflow: GATES_WORKFLOW, sha });
  if (!gatesRun) errors.push(`no successful Margin gates run (${GATES_WORKFLOW}) on main for ${sha}`);
  const result = { errors, sha, version, platform, gatesRunId: gatesRun?.id ?? null };
  if (platform === 'windows') {
    const windowsRun = successfulRun(windowsRuns, { workflow: WINDOWS_COMPILE_WORKFLOW, sha });
    if (!windowsRun) errors.push(`no successful Windows compile run (${WINDOWS_COMPILE_WORKFLOW}) on main for ${sha}`);
    errors.push(...macFirstErrors(releases, version));
    result.windowsRunId = windowsRun?.id ?? null;
  }
  errors.push(...existingReleaseErrors(releases, tag));
  return result;
}

// Test release preflight (PLAN R14). Windows compile and the formal release's
// Mac-first and existing-release rules do not apply to test packages.
export function testPreflight({ tag, sha, packageVersion, onMain, gatesRuns }) {
  const errors = [];
  let parsed;
  try { parsed = parseTestTag(tag); } catch (error) { return { errors: [error.message] }; }
  const { version, platform } = parsed;
  if (version !== packageVersion) errors.push(`tag version ${version} differs from package.json version ${packageVersion}`);
  if (!COMMIT_SHA.test(String(sha ?? ''))) errors.push(`not a commit sha: ${sha}`);
  if (onMain !== true) errors.push(`tagged commit ${sha} is not on main`);
  const gatesRun = successfulRun(gatesRuns, { workflow: GATES_WORKFLOW, sha });
  if (!gatesRun) errors.push(`no successful Margin gates run (${GATES_WORKFLOW}) on main for ${sha}`);
  return { errors, sha, version, platform, gatesRunId: gatesRun?.id ?? null };
}

// Checks `git ls-remote --tags origin refs/tags/<tag> refs/tags/<tag>^{}` output (PLAN
// R13-R14 allow lightweight tags only): exactly one line, named exactly refs/tags/<tag>,
// on `sha`. A ^{} line means an annotated tag and is refused even when it peels to
// `sha`. Returns every problem found; empty means the tag is good.
export function remoteTagErrors(output, { tag, sha }) {
  try { parsePublishTag(tag); } catch (error) { return [error.message]; }
  if (!COMMIT_SHA.test(String(sha ?? ''))) return [`not a commit sha: ${sha}`];
  const ref = `refs/tags/${tag}`;
  const lines = String(output ?? '').split(/\r?\n/).filter((line) => line.trim() !== '');
  if (!lines.length) return [`remote tag ${ref} is missing`];
  const errors = [];
  const entries = lines.map((line) => /^([0-9a-f]{40})\t(\S+)$/.exec(line));
  if (entries.some((entry) => !entry)) errors.push(`unreadable git ls-remote output: ${JSON.stringify(lines)}`);
  if (entries.some((entry) => entry?.[2] === `${ref}^{}`)) errors.push(`remote tag ${ref} is an annotated tag; release and test tags must be lightweight`);
  if (lines.length !== 1) errors.push(`expected exactly one remote line for ${ref}, got ${lines.length}`);
  const [entry] = entries;
  if (lines.length === 1 && entry) {
    if (entry[2] !== ref) errors.push(`remote ref ${entry[2]} is not ${ref}`);
    else if (entry[1] !== sha) errors.push(`remote tag ${ref} points at ${entry[1]}, expected ${sha} (the tag moved)`);
  }
  return errors;
}

const defaultGit = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

// Asks origin for the tag; `git` runs one git command and returns its stdout (it is
// injectable for tests). The tag name is validated before git sees it.
export function checkRemoteTag({ tag, sha }, git = defaultGit) {
  try { parsePublishTag(tag); } catch (error) { return [error.message]; }
  const ref = `refs/tags/${tag}`;
  let output;
  try {
    output = git(['ls-remote', '--exit-code', '--tags', 'origin', ref, `${ref}^{}`]);
  } catch (error) {
    return [error.status === 2 ? `remote tag ${ref} is missing` : `git ls-remote failed (exit ${error.status ?? 'unknown'})`];
  }
  return remoteTagErrors(output, { tag, sha });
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

export function options(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`bad argument: ${argv[i]}`);
    result[argv[i].slice(2)] = argv[i + 1];
  }
  return result;
}

const readJson = (file) => (file ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined);

export function required(opts, names) {
  for (const name of names) if (!opts[name]) throw new Error(`--${name} is required`);
}

// Prints every reason and returns a failing exit code; errors reading the inputs count.
export function runCommand(name, run) {
  try {
    const errors = run();
    for (const error of errors) console.error(`${name}: ${error}`);
    return errors.length ? 1 : 0;
  } catch (error) {
    console.error(`${name}: ${error.message}`);
    return 1;
  }
}

function onMainOption(opts) {
  if (!['yes', 'no'].includes(opts['on-main'])) throw new Error('--on-main must be yes or no');
  return opts['on-main'] === 'yes';
}

// Writes the outputs only after every rule passed.
function decide(result, outputs) {
  console.log(JSON.stringify(result, null, 2));
  if (result.errors.length) return result.errors;
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(outputs).map(([name, value]) => `${name}=${value}\n`).join(''));
  }
  return [];
}

function check(opts) {
  required(opts, ['tag', 'sha', 'on-main', 'package', 'gates-runs', 'releases']);
  const result = preflight({
    tag: opts.tag, sha: opts.sha, onMain: onMainOption(opts),
    packageVersion: readJson(opts.package)?.version,
    gatesRuns: readJson(opts['gates-runs']), windowsRuns: readJson(opts['windows-runs']),
    releases: releaseList(fs.readFileSync(opts.releases, 'utf8')),
  });
  return decide(result, {
    sha: result.sha, version: result.version, platform: result.platform, gates_run_id: result.gatesRunId,
    ...(result.platform === 'windows' ? { windows_run_id: result.windowsRunId } : {}),
  });
}

function checkTest(opts) {
  required(opts, ['tag', 'sha', 'on-main', 'package', 'gates-runs']);
  const result = testPreflight({
    tag: opts.tag, sha: opts.sha, onMain: onMainOption(opts),
    packageVersion: readJson(opts.package)?.version, gatesRuns: readJson(opts['gates-runs']),
  });
  return decide(result, { sha: result.sha, version: result.version, platform: result.platform, gates_run_id: result.gatesRunId });
}

function remoteTag(opts) {
  required(opts, ['tag', 'sha']);
  const errors = checkRemoteTag({ tag: opts.tag, sha: opts.sha });
  if (!errors.length) console.log(`remote tag refs/tags/${opts.tag} is a lightweight tag on ${opts.sha}`);
  return errors;
}

function notes(opts) {
  required(opts, ['tag', 'sha', 'out']);
  fs.writeFileSync(opts.out, releaseNotes({ tag: opts.tag, sha: opts.sha }));
  return [];
}

const COMMANDS = { check: ['release preflight', check], 'check-test': ['test preflight', checkTest], 'remote-tag': ['remote tag', remoteTag], notes: ['release notes', notes] };

function main([command, ...rest]) {
  if (!COMMANDS[command]) {
    console.error('usage: release-preflight.mjs check|check-test|remote-tag|notes --tag <tag> ...');
    return 1;
  }
  const [name, run] = COMMANDS[command];
  return runCommand(name, () => run(options(rest)));
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
