// FROZEN (historical record): this script is a one-off experiment run on Windows on
// 2026-12-01 for B-02. It is no longer maintained and runs only on win32. Ongoing
// regression coverage is the AG24 case in tests/margin/outbound-renderer.test.mjs and
// electron/margin/__tests__/navigationPolicy.test.mjs.
//
// B-02 exploit-precondition experiment: a link dragged from another application and
// dropped onto an app window (the app registers no dragover/drop handlers). The drop is
// simulated with the DevTools protocol (Input.dispatchDragEvent), i.e. a browser-level
// drag with text/uri-list data, not page script.
//
//   node scripts/margin/isolation/run-node.mjs --allow-exec Electron docs/margin/evidence/B-02/b02-drop.mjs [--out <new dir>]
//
// Writes drop.json (home directory replaced by <HOME>) into a new directory: --out <dir>,
// or docs/margin/evidence/B-02/raw/run-<ISO time>/. The directory must not exist yet and
// the file is created with flag 'wx', so an earlier run is never overwritten.
//
// Driveless targets (file:///etc/hosts, the driveless sandbox path) only mean something
// with Windows drive semantics; on macOS/Linux file:///etc/hosts is a real system file.
// They are dropped only on win32 (elsewhere recorded as skipped), and for them no page
// text is read.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchApp, windowWithQuery } from '../../../../tests/margin/launch-app.mjs';
import { mainRead, mainDo } from '../../../../tests/margin/main-eval.mjs';
import { makeSandbox, readBlocked, REPO } from '../../../../scripts/margin/isolation/env.mjs';

// Windows only, checked before any directory, sandbox or server is created. The imports
// above only load modules; they create no files and start nothing.
if (process.platform !== 'win32') {
  console.error(`b02-drop.mjs is a frozen Windows-only experiment (B-02, 2026-12-01); not run on ${process.platform}.`);
  process.exit(1);
}

const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 && process.argv[outArg + 1]
  ? path.resolve(process.argv[outArg + 1])
  : path.join(REPO, 'docs/margin/evidence/B-02/raw', `run-${new Date().toISOString().replace(/[:.]/g, '-')}`);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.mkdirSync(OUT); // EEXIST for a directory an earlier run used
const writeOut = (name, text) => fs.writeFileSync(path.join(OUT, name), text, { flag: 'wx' });
const IS_WIN = process.platform === 'win32';
const SKIP_REASON = `skipped on ${process.platform}: driveless target may resolve to a real file outside the sandbox`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const user = path.basename(os.userInfo().homedir);
const redact = s => String(s)
  .replace(new RegExp(`Users(?:[\\\\/]|%2F|%5C|%2f|%5c)+${user}`, 'g'), '<HOME>')
  .replace(new RegExp(user, 'g'), '<USER>');

const sandbox = makeSandbox('b02drop');
const evilPath = path.join(sandbox.root, 'evil', 'evil.html');
fs.mkdirSync(path.dirname(evilPath), { recursive: true });
fs.writeFileSync(evilPath, '<!doctype html><title>EVIL-LOADED</title><body>B02 evil page<script>document.title = "EVIL-LOADED|api=" + typeof window.electronAPI</script></body>');
const goodUrl = pathToFileURL(evilPath).href;
const driveless = goodUrl.replace(/^file:\/\/\/[A-Za-z]:/, 'file://');
const enc5C = goodUrl.slice(0, goodUrl.lastIndexOf('/')) + '%5C' + goodUrl.slice(goodUrl.lastIndexOf('/') + 1);

const results = { cases: [] };
let app;
try {
  ({ app } = await launchApp(sandbox, { NODE_ENV: 'production' }));
  const page = await windowWithQuery(app, 'window=launcher', 30_000);
  await page.waitForLoadState('domcontentloaded');
  await sleep(2_000);
  const startUrl = page.url();
  await mainDo(app, ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('window=launcher')).webContents;
    const st = (globalThis.__b02d = { wc, events: [] });
    const push = (ev, extra) => st.events.push({ ev, ...extra });
    wc.prependListener('will-navigate', e => push('will-navigate', { url: e.url }));
    wc.on('did-start-navigation', e => { if (e.isMainFrame) push('did-start-navigation', { url: e.url }); });
    wc.on('did-navigate', (_e, url) => push('did-navigate', { url }));
    wc.on('did-fail-load', (_e, code, desc, url, main) => { if (main) push('did-fail-load', { code, desc, url }); });
    wc.on('page-title-updated', (_e, title) => push('page-title', { title }));
    process.on('uncaughtExceptionMonitor', err => push('uncaughtException', { message: String(err && err.message).split('\n')[0] }));
  }, undefined, 'instrument');
  const cdp = await page.context().newCDPSession(page);
  for (const [id, url] of [['ctrl-foreign-drive', goodUrl], ['ctrl-https', 'https://b02.invalid/x'], ['etc-hosts', 'file:///etc/hosts'], ['driveless-evil', driveless], ['enc5C-evil', enc5C]]) {
    const isDriveless = id === 'etc-hosts' || id === 'driveless-evil';
    if (isDriveless && !IS_WIN) {
      results.cases.push({ id, url, skipped: SKIP_REASON });
      console.log(redact(`[b02-drop] ${id}: ${SKIP_REASON}`));
      continue;
    }
    await mainRead(app, () => { globalThis.__b02d.events.length = 0; }, undefined, 'clear');
    const data = { items: [{ mimeType: 'text/uri-list', data: url }, { mimeType: 'text/plain', data: url }], dragOperationsMask: 1 | 2 | 16 };
    const rec = { id, url };
    try {
      for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 200, y: 200, data });
      rec.trigger = 'dispatched';
    } catch (e) { rec.trigger = `failed: ${e.message.split('\n')[0]}`; }
    await sleep(3_000);
    const after = await mainRead(app, () => ({ events: globalThis.__b02d.events.slice(), url: globalThis.__b02d.wc.getURL(), title: globalThis.__b02d.wc.getTitle() }), undefined, 'after');
    Object.assign(rec, { events: after.events, finalUrl: after.url, title: after.title, navigatedAway: after.url !== startUrl });
    if (rec.navigatedAway) {
      rec.probe = await mainDo(app, (_, readBody) => globalThis.__b02d.wc.executeJavaScript(readBody
        ? '({ api: typeof window.electronAPI, body: (document.body && document.body.innerText || "").slice(0, 60) })'
        : '({ api: typeof window.electronAPI, body: "not read (driveless target)" })', false).catch(e => ({ err: String(e.message) })), !isDriveless, 'probe');
      await mainDo(app, (_, u) => globalThis.__b02d.wc.loadURL(u).catch(() => {}), startUrl, 'restore');
      await sleep(2_000);
    }
    results.cases.push(rec);
    console.log(redact(`[b02-drop] ${JSON.stringify(rec)}`));
  }
} finally {
  if (app) await app.close();
}
results.blocked = readBlocked(sandbox).map(r => `${r.kind} ${r.detail}`);
writeOut('drop.json', redact(JSON.stringify(results, null, 2)));
console.log(redact(`[b02-drop] wrote ${path.join(OUT, 'drop.json')}`));
