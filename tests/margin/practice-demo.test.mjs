// Margin practice mode, demo and the rehearsal's start (product.md 练习模式; architecture.md route steps 1 to 3).
//
// Runs the real app under the isolation guard with no key, no speech provider and no permission,
// and drives one whole demo through the real start entry, the real overlay and the real end flow:
//   Practice button -> Demo -> scripted interview (both channels) -> What to answer -> written exam
//   (screenshot answered from the built-in problem picture) -> back to the interview -> End ->
//   the saved record carries the practice flag, opens as a review and can be deleted.
// It asserts that the whole demo sent no outbound request (main-process fetch, http and socket
// counters, renderer requests and the isolation guard's blocked list), that the user's screen was
// never captured (desktopCapturer never called; the screenshot is the built-in picture), that
// the saved written-exam choice never changed, and that a v17 database migrates to v18 with its
// old meetings unflagged.
//
// The demo plays an external script (MARGIN_DEV_PRACTICE_SCRIPT, honoured by unpackaged builds only)
// with the same format as the built-in ones but a compressed timeline.
//
// Prerequisites: `node scripts/build-electron.js` and `npx vite build`.
// Run:
//   node scripts/margin/isolation/run-node.mjs --allow-exec Electron \
//     --test --test-timeout=240000 tests/margin/practice-demo.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launchApp, windowWithQuery, readMainErrors } from './launch-app.mjs';
import { makeSandbox, readBlocked, REPO } from '../../scripts/margin/isolation/env.mjs';

const SCRIPT = {
  format: 'margin-practice-script/1', language: 'en', title: 'Practice test interview',
  turns: [
    { id: 'q1', channel: 'interviewer', at: 800, durationMs: 1200, text: 'Please introduce yourself.' },
    { id: 'a1', channel: 'user', at: 2400, durationMs: 1500, text: 'I build backend services.' },
    { id: 'q2', channel: 'interviewer', at: 9000, durationMs: 1200, text: 'How would you design a link shortener?' },
  ],
  answers: [
    { action: 'what-to-say', text: 'Nothing yet.', firstTokenMs: 0, intervalMs: 2 },
    { action: 'what-to-say', after: 'q1', text: 'Intro answer from the script.', firstTokenMs: 0, intervalMs: 2 },
    { action: 'what-to-say', after: 'q2', text: 'Design answer from the script.', firstTokenMs: 0, intervalMs: 2, failure: 'first-token-timeout' },
    { action: 'screenshot', text: 'Code answer from the script.', firstTokenMs: 0, intervalMs: 2 },
  ],
  exam: { image: 'problem.png' },
};

let sandbox;
let app;
let env;
let mainErrorsLog;
let mainPid;
let userDataPath;
let scriptDir;
const closeTimeout = 30_000;

async function launch() {
  ({ app, mainErrorsLog, mainPid, userDataPath } = await launchApp(sandbox, env));
}
async function closeApp() {
  let timer;
  const closed = app.close().then(() => 'closed');
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), closeTimeout); });
  try { if (await Promise.race([closed, late]) === 'closed') return; } finally { clearTimeout(timer); }
  try { process.kill(mainPid, 'SIGKILL'); } catch { /* already gone */ }
  closed.catch(() => {});
  throw Object.assign(new Error(`closing the app did not finish within ${closeTimeout} ms`), { closeTimeout: true });
}
const launcherWindow = async () => {
  const w = await windowWithQuery(app, 'window=launcher');
  await w.waitForLoadState('domcontentloaded');
  return w;
};
const overlayWindow = async () => {
  const w = await windowWithQuery(app, 'window=overlay');
  await w.waitForLoadState('domcontentloaded');
  return w;
};
async function waitFor(fn, what, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}
const bodyText = (page) => page.evaluate(() => document.body.innerText);

// Counts everything the main process could send out, from now on. The isolation guard blocks
// real network access too; these counters show that nothing even tried through the app's own paths.
async function watchOutbound() {
  await app.evaluate(({ session, desktopCapturer }) => {
    const watch = (globalThis.__practiceWatch = { fetch: 0, http: 0, socket: 0, renderer: 0, desktopCapturer: 0, urls: [] });
    const realFetch = globalThis.fetch;
    globalThis.fetch = function (...args) { watch.fetch++; watch.urls.push(String(args[0]?.url ?? args[0])); return realFetch.apply(this, args); };
    for (const name of ['http', 'https']) {
      const mod = process.getBuiltinModule(name);
      const request = mod.request;
      mod.request = function (...args) { watch.http++; watch.urls.push(name + ' request'); return request.apply(this, args); };
    }
    const net = process.getBuiltinModule('net');
    const connect = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (...args) {
      const first = args[0];
      const pipe = typeof first === 'string' || (first && typeof first === 'object' && first.path);
      if (!pipe) { watch.socket++; watch.urls.push('socket ' + JSON.stringify(first)); }
      return connect.apply(this, args);
    };
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, callback) => {
      watch.renderer++; watch.urls.push(details.url); callback({});
    });
    const sources = desktopCapturer.getSources;
    desktopCapturer.getSources = function (...args) { watch.desktopCapturer++; return sources.apply(this, args); };
  });
}
const watched = () => app.evaluate(() => globalThis.__practiceWatch);

test.before(async () => {
  sandbox = makeSandbox('practice-demo');
  scriptDir = path.join(sandbox.root, 'practice-script');
  fs.mkdirSync(scriptDir, { recursive: true });
  fs.writeFileSync(path.join(scriptDir, 'script.json'), JSON.stringify(SCRIPT));
  fs.copyFileSync(path.join(REPO, 'assets/practice/exam-problem.en.png'), path.join(scriptDir, 'problem.png'));
  // No key, no speech provider, no permission double and no screenshot fixture: the demo needs none.
  env = { NODE_ENV: 'production', MARGIN_DEV_PRACTICE_SCRIPT: path.join(scriptDir, 'script.json') };
  await launch();
});

test.after(async () => {
  let failure;
  try { if (app) await closeApp(); } catch (error) { failure = error; }
  assert.equal(failure?.message, undefined, 'the app quits when closed');
  const blocked = sandbox ? readBlocked(sandbox).filter((b) => !['permission', 'device', 'local-exec'].includes(b.kind)) : [];
  assert.deepEqual(blocked.map((b) => `${b.kind} ${b.detail}`), [], 'no outbound attempt reached the isolation guard');
  const mainErrors = mainErrorsLog ? readMainErrors(mainErrorsLog, mainPid) : [];
  assert.deepEqual(mainErrors.map((e) => `${e.kind}: ${e.detail.split('\n')[0]}`), [], 'no main-process exception');
});

test('a demo runs from the Practice button to its saved review with no key, no permission, no network and no screen capture', async () => {
  const launcher = await launcherWindow();
  const settingsFile = path.join(userDataPath, 'settings.json');
  const settingsBefore = fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile, 'utf8') : null;
  assert.equal(await launcher.evaluate(() => window.electronAPI.getSttProvider()), 'none', 'no speech provider is configured');
  assert.equal(await launcher.evaluate(() => window.electronAPI.getPracticeState()), null);
  // A real meeting still needs its speech provider: practice does not loosen that.
  const real = await launcher.evaluate(() => window.electronAPI.startMeeting());
  assert.equal(real?.success, false);
  assert.match(real.error, /STT is not configured/);

  await watchOutbound();
  // Control: the counters do see a request made through the main process's fetch.
  await app.evaluate(async () => { try { await fetch('data:text/plain,control'); } catch { /* the outbound policy refuses it; the call was still counted */ } });
  assert.equal((await watched()).fetch, 1, 'the outbound counter works');
  await app.evaluate(() => { Object.assign(globalThis.__practiceWatch, { fetch: 0, urls: [] }); });

  // Start through the launcher's own Practice button.
  await launcher.evaluate(() => { for (const [key, value] of Object.entries({ natively_seen_startup_v1: 'true', natively_perms_shown_v1: '1' })) localStorage.setItem(key, value); });
  await launcher.reload();
  await launcher.waitForLoadState('domcontentloaded');
  await launcher.getByRole('button', { name: 'Practice', exact: true }).click({ timeout: 30_000 });
  await launcher.getByRole('button', { name: 'Demo' }).click({ timeout: 15_000 });
  await waitFor(() => launcher.evaluate(() => window.electronAPI.getMeetingActive()), 'the practice to start');
  assert.equal(await launcher.evaluate(() => window.electronAPI.getPracticeState()), 'demo');

  // A practice and a real meeting exclude each other.
  const duringReal = await launcher.evaluate(() => window.electronAPI.startMeeting());
  assert.deepEqual([duringReal.success, duringReal.error], [false, 'A practice is running. End it before starting a meeting.']);
  const duringPractice = await launcher.evaluate(() => window.electronAPI.startMeeting({ practice: 'demo' }));
  assert.deepEqual([duringPractice.success, duringPractice.error], [false, 'A meeting is running. End it before starting a practice.']);

  // The overlay is the real meeting window; it says it is a practice and replays the script on both channels.
  const overlay = await overlayWindow();
  await waitFor(async () => /Practice/.test(await bodyText(overlay)), 'the Practice marker in the meeting window');
  await waitFor(async () => (await bodyText(overlay)).includes('Please introduce yourself.'), 'the interviewer line');
  // The microphone channel replays the candidate (the overlay shows only the interviewer's rolling transcript); the saved transcript below proves it.
  await new Promise((r) => setTimeout(r, 4_000));
  const shown = await bodyText(overlay);
  assert.ok(!/not configured/i.test(shown), `the missing speech provider is not reported during a practice: ${shown}`);

  // What to answer, through the real button: the pre-written answer streams in.
  await overlay.getByRole('button', { name: 'What to answer?' }).click({ timeout: 15_000 });
  await waitFor(async () => (await bodyText(overlay)).includes('Intro answer from the script.'), 'the scripted answer');
  // The preset failure: the second question's answer stalls until the real first-token limit (10 s)
  // ends it, the window offers Retry, and Retry resends the original input and gets the answer.
  await waitFor(async () => (await bodyText(overlay)).includes('How would you design a link shortener?'), 'the second question', 30_000);
  await new Promise((r) => setTimeout(r, 5_500)); // the window ignores a repeated action within 5 s
  await overlay.getByRole('button', { name: 'What to answer?' }).click({ timeout: 15_000 });
  const retry = overlay.getByRole('button', { name: 'Retry', exact: true });
  await retry.waitFor({ state: 'visible', timeout: 30_000 }).catch(async (error) => { throw new Error(`${error.message}
${await bodyText(overlay)}`); });
  assert.ok(!(await bodyText(overlay)).includes('Design answer from the script.'), 'the first run produced no answer');
  await retry.click();
  await waitFor(async () => (await bodyText(overlay)).includes('Design answer from the script.'), 'the answer after Retry');

  // Typed text is not covered by a demo script.
  const typed = await overlay.evaluate(() => new Promise((resolve) => {
    let text = '';
    const off = window.electronAPI.onGeminiStreamToken((token) => { text += token; });
    const done = window.electronAPI.onGeminiStreamDone(() => { off(); done(); resolve(text); });
    window.electronAPI.streamGeminiChat('free question', undefined, undefined, { generationKind: 'interview', owner: 'natively' });
  }));
  assert.equal(typed, 'The demo only has pre-written answers. Rehearsal lets you try real answers.');

  // Written exam: switch, take a screenshot, get the written answer; the picture is the built-in one.
  assert.equal((await overlay.evaluate(() => window.electronAPI.setInterviewMode(false))).enabled, true);
  const shot = await overlay.evaluate(() => window.electronAPI.takeScreenshot());
  assert.ok(shot?.path, `takeScreenshot: ${JSON.stringify(shot)}`);
  assert.deepEqual(fs.readFileSync(shot.path), fs.readFileSync(path.join(scriptDir, 'problem.png')), 'the screenshot is the built-in problem picture, not the screen');
  const written = await overlay.evaluate((file) => new Promise((resolve) => {
    let text = '';
    const off = window.electronAPI.onGeminiStreamToken((token) => { text += token; });
    const done = window.electronAPI.onGeminiStreamDone(() => { off(); done(); resolve(text); });
    window.electronAPI.streamGeminiChat('Solve the problem in the screenshot.', [file], undefined, { generationKind: 'written', owner: 'natively', screenshotOnly: true });
  }), shot.path);
  assert.equal(written, 'Code answer from the script.');
  // Back to the interview without a speech provider or microphone.
  assert.equal((await overlay.evaluate(() => window.electronAPI.setInterviewMode(true))).enabled, false);
  assert.equal(await overlay.evaluate(() => window.electronAPI.getMeetingActive()), true);

  // End through the real end flow; the saved practice opens as its review in the launcher.
  const known = new Set((await launcher.evaluate(() => window.electronAPI.getRecentMeetings())).map((m) => m.id));
  const ended = await overlay.evaluate(() => window.electronAPI.endMeeting());
  assert.equal(ended?.success, true, `endMeeting: ${JSON.stringify(ended)}`);
  const saved = await waitFor(async () => (await launcher.evaluate(() => window.electronAPI.getRecentMeetings())).find((m) => !known.has(m.id)), 'the saved practice');
  assert.equal(saved.practice, true, 'the list marks it as a practice');
  assert.equal(saved.title, SCRIPT.title);
  const details = await launcher.evaluate((id) => window.electronAPI.getMeetingDetails(id), saved.id);
  assert.equal(details.practice, true);
  const lines = details.transcript.map((t) => `${t.speaker}: ${t.text}`);
  assert.ok(lines.includes('interviewer: Please introduce yourself.'), `transcript: ${lines}`);
  assert.ok(lines.includes('user: I build backend services.'));
  assert.ok(details.usage.some((u) => u.answer === 'Intro answer from the script.'), 'the usage record lists the scripted answer');
  await waitFor(async () => (await bodyText(launcher)).includes('Please introduce yourself.'), 'the review opened in the launcher');
  assert.ok(await launcher.getByText('Practice', { exact: true }).count() > 0, 'the review is tagged as a practice');
  assert.equal(await launcher.evaluate(() => window.electronAPI.getPracticeState()), null);
  assert.equal(await launcher.evaluate(() => window.electronAPI.getMeetingActive()), false);

  // Nothing the user saved changed, nothing was sent, and the screen was never captured.
  assert.equal(fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile, 'utf8') : null, settingsBefore, 'settings.json is untouched by the practice');
  assert.equal((await launcher.evaluate(() => window.electronAPI.getWrittenExam())).enabled, false, 'the saved written-exam choice is unchanged');
  const watch = await watched();
  assert.deepEqual({ fetch: watch.fetch, http: watch.http, socket: watch.socket, renderer: watch.renderer, urls: watch.urls }, { fetch: 0, http: 0, socket: 0, renderer: 0, urls: [] }, 'zero outbound requests during the whole demo');
  assert.equal(watch.desktopCapturer, 0, 'the screen was never captured');

  // The practice is an ordinary record otherwise: deletable.
  assert.equal(await launcher.evaluate((id) => window.electronAPI.deleteMeeting(id), saved.id), true);
  assert.equal((await launcher.evaluate(() => window.electronAPI.getRecentMeetings())).some((m) => m.id === saved.id), false);
});

test('a rehearsal shows its cost notice, needs a local voice, and is refused with the real meeting reason without a speech service', async () => {
  const launcher = await launcherWindow();
  assert.equal(await launcher.evaluate(() => window.electronAPI.getSttProvider()), 'none');
  // The same start entry the dialog uses: a rehearsal runs the real start checks, so no speech service means the real refusal.
  const refused = await launcher.evaluate(() => window.electronAPI.startMeeting({ practice: 'rehearsal' }));
  assert.equal(refused?.success, false);
  assert.match(refused.error, /STT is not configured/);
  assert.equal(await launcher.evaluate(() => window.electronAPI.getPracticeState()), null, 'a refused rehearsal leaves no practice behind');
  assert.equal(await launcher.evaluate(() => window.electronAPI.getMeetingActive()), false);

  const stubVoices = (voices) => launcher.evaluate((list) => {
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => list, addEventListener() {}, removeEventListener() {}, speak() {}, cancel() {},
    } });
  }, voices);
  const openRehearsal = async () => {
    await launcher.getByRole('button', { name: 'Practice', exact: true }).click({ timeout: 30_000 });
    await launcher.getByRole('button', { name: 'Rehearsal' }).click({ timeout: 15_000 });
  };
  await launcher.evaluate(() => { for (const [key, value] of Object.entries({ natively_seen_startup_v1: 'true', natively_perms_shown_v1: '1' })) localStorage.setItem(key, value); });
  await launcher.reload();
  await launcher.waitForLoadState('domcontentloaded');

  // Only a remote voice exists: the start is refused and says why.
  await stubVoices([{ name: 'Cloud', lang: 'en-US', localService: false, default: true }]);
  await openRehearsal();
  await waitFor(async () => /no local voice/.test(await bodyText(launcher)), 'the missing-voice reason');
  assert.match(await bodyText(launcher), /real speech-to-text and model services and incurs their cost/);
  assert.match(await bodyText(launcher), /volume up/);
  assert.equal(await launcher.getByRole('button', { name: 'Start rehearsal' }).isDisabled(), true);
  await launcher.getByRole('button', { name: 'Cancel' }).click();

  // A local voice exists: after the confirmation the real start runs and refuses for the missing speech service.
  await stubVoices([{ name: 'Zira', lang: 'en-US', localService: true, default: true }]);
  await openRehearsal();
  const start = launcher.getByRole('button', { name: 'Start rehearsal' });
  await waitFor(async () => !(await start.isDisabled()), 'the start to be enabled');
  await start.click();
  await waitFor(async () => /no speech provider is set up/.test(await bodyText(launcher)), 'the real start refusal in the launcher');
  assert.equal(await launcher.evaluate(() => window.electronAPI.getMeetingActive()), false);
  assert.equal(await launcher.evaluate(() => window.electronAPI.getPracticeState()), null);
});

test('a version 17 database migrates to 18 with its old meetings unflagged, and new practices are flagged', async () => {
  // Make the database look like an older build wrote it: no practice column, version 17, one old meeting.
  const dbPath = path.join(userDataPath, 'natively.db');
  assert.ok(dbPath.startsWith(sandbox.root));
  const aged = await app.evaluate((_e, { file, repo }) => {
    const req = process.getBuiltinModule('module').createRequire(`${repo}/package.json`);
    const Database = req('better-sqlite3');
    const db = new Database(file);
    try {
      db.exec('ALTER TABLE meetings DROP COLUMN practice');
      db.pragma('user_version = 17');
      db.prepare('INSERT INTO meetings (id, title, start_time, duration_ms, summary_json, created_at, is_processed) VALUES (?, ?, ?, ?, ?, ?, 1)')
        .run('old-meeting', 'Old meeting', 1, 65_000, '{}', '2026-01-02T03:04:05.000Z');
      db.prepare('INSERT INTO transcripts (meeting_id, speaker, content, timestamp_ms) VALUES (?, ?, ?, ?)').run('old-meeting', 'user', 'an old line', 1);
      return { version: db.pragma('user_version', { simple: true }), columns: db.prepare('PRAGMA table_info(meetings)').all().map((c) => c.name) };
    } finally { db.close(); }
  }, { file: dbPath, repo: REPO });
  assert.equal(aged.version, 17);
  assert.ok(!aged.columns.includes('practice'), 'the aged database has no practice column');
  await closeApp();

  await launch();
  const launcher = await launcherWindow();
  await new Promise((r) => setTimeout(r, 2_000)); // let the first page load settle before the main-process call
  const schema = await app.evaluate((_e, { file, repo }) => {
    const req = process.getBuiltinModule('module').createRequire(`${repo}/package.json`);
    const Database = req('better-sqlite3');
    const db = new Database(file, { readonly: true });
    try {
      return { version: db.pragma('user_version', { simple: true }), columns: db.prepare('PRAGMA table_info(meetings)').all().map((c) => c.name),
        defaults: db.prepare("SELECT practice FROM meetings WHERE id = 'old-meeting'").get() };
    } finally { db.close(); }
  }, { file: dbPath, repo: REPO });
  assert.equal(schema.version, 18);
  assert.ok(schema.columns.includes('practice'));
  assert.equal(schema.defaults.practice, 0, 'the old meeting is not a practice');
  const list = await launcher.evaluate(() => window.electronAPI.getRecentMeetings());
  const old = list.find((m) => m.id === 'old-meeting');
  assert.ok(old && !old.practice, 'the history list shows it as an ordinary meeting');
  const details = await launcher.evaluate(() => window.electronAPI.getMeetingDetails('old-meeting'));
  assert.deepEqual([details.title, details.practice, details.transcript.map((t) => t.text)], ['Old meeting', undefined, ['an old line']]);

  // A practice started after the migration is flagged, and the old row still is not.
  const started = await launcher.evaluate(() => window.electronAPI.startMeeting({ practice: 'demo' }));
  assert.equal(started?.success, true, JSON.stringify(started));
  await new Promise((r) => setTimeout(r, 1_500)); // MeetingPersistence's one-second minimum
  assert.equal((await launcher.evaluate(() => window.electronAPI.endMeeting())).success, true);
  const after = await waitFor(async () => (await launcher.evaluate(() => window.electronAPI.getRecentMeetings())).filter((m) => m.practice), 'the flagged practice');
  assert.equal(after.length, 1);
  assert.equal((await launcher.evaluate(() => window.electronAPI.getRecentMeetings())).find((m) => m.id === 'old-meeting').practice, undefined);
});

test('with "do not save meetings" on, a practice is not saved either', async () => {
  const launcher = await launcherWindow();
  await launcher.evaluate(() => window.electronAPI.setMeetingRetention?.('never'));
  const before = (await launcher.evaluate(() => window.electronAPI.getRecentMeetings())).length;
  const started = await launcher.evaluate(() => window.electronAPI.startMeeting({ practice: 'demo', doNotPersist: true }));
  assert.equal(started?.success, true, JSON.stringify(started));
  await new Promise((r) => setTimeout(r, 1_500));
  assert.equal((await launcher.evaluate(() => window.electronAPI.endMeeting())).success, true);
  await waitFor(async () => (await launcher.evaluate(() => window.electronAPI.getPracticeState())) === null, 'the practice to end');
  await new Promise((r) => setTimeout(r, 1_000));
  assert.equal((await launcher.evaluate(() => window.electronAPI.getRecentMeetings())).length, before, 'nothing new was saved');
});
