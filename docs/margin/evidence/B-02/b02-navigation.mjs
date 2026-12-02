// FROZEN (historical record): this script is a one-off experiment run on Windows on
// 2026-12-01 for B-02. It is no longer maintained and runs only on win32. Ongoing
// regression coverage is the AG24 case in tests/margin/outbound-renderer.test.mjs and
// electron/margin/__tests__/navigationPolicy.test.mjs.
//
// B-02 experiment: does a file: URL that makes navigationPolicy.isAppPage throw
// (fileURLToPath without try) let a renderer navigation through, and does foreign
// content then load beside the preload API? Verification only; no product code changes.
//
// Run from the repository root, under the isolation guard:
//   node scripts/margin/isolation/run-node.mjs --allow-exec Electron docs/margin/evidence/B-02/b02-navigation.mjs [--out <new dir>]
//
// Writes navigation-matrix.json (home directory replaced by <HOME>) into a new directory:
// --out <dir>, or docs/margin/evidence/B-02/raw/run-<ISO time>/. The directory must not
// exist yet and the file is created with flag 'wx', so an earlier run is never overwritten.
//
// Driveless targets (file:///etc/hosts and every URL derived from the driveless form of
// the sandbox path) only mean something with Windows drive semantics; on macOS/Linux
// file:///etc/hosts is a real system file outside the sandbox. They run only on win32
// (elsewhere recorded as skipped), and for them no page text is read: only whether the
// load succeeded or its error code, the URL and the title.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchApp, windowWithQuery, readMainErrors } from '../../../../tests/margin/launch-app.mjs';
import { mainRead, mainDo } from '../../../../tests/margin/main-eval.mjs';
import { makeSandbox, readBlocked, REPO } from '../../../../scripts/margin/isolation/env.mjs';

// Windows only, checked before any directory, sandbox or server is created. The imports
// above only load modules; they create no files and start nothing.
if (process.platform !== 'win32') {
  console.error(`b02-navigation.mjs is a frozen Windows-only experiment (B-02, 2026-12-01); not run on ${process.platform}.`);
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

const sandbox = makeSandbox('b02');
const evilDir = path.join(sandbox.root, 'evil');
fs.mkdirSync(evilDir, { recursive: true });
const evilPath = path.join(evilDir, 'evil.html');
fs.writeFileSync(evilPath, `<!doctype html><meta charset="utf-8"><title>EVIL-LOADED</title><body>B02 evil page<script>
document.title = 'EVIL-LOADED|api=' + typeof window.electronAPI;
(async () => {
  try { const r = await window.electronAPI.getThemeMode(); document.title += '|getThemeMode=' + JSON.stringify(r); }
  catch (e) { document.title += '|apiErr=' + (e && e.message); }
})();
</script></body>`);

const goodUrl = pathToFileURL(evilPath).href;                 // file:///C:/Users/.../evil.html
const driveless = goodUrl.replace(/^file:\/\/\/[A-Za-z]:/, 'file://');   // file:///Users/.../evil.html
const lastSep = goodUrl.lastIndexOf('/');
const enc2F = goodUrl.slice(0, lastSep) + '%2F' + goodUrl.slice(lastSep + 1);
const enc5C = goodUrl.slice(0, lastSep) + '%5C' + goodUrl.slice(lastSep + 1);
const drivelessEnc2F = driveless.slice(0, driveless.lastIndexOf('/')) + '%2F' + driveless.slice(driveless.lastIndexOf('/') + 1);
const drivelessPath = driveless.slice('file://'.length);      // /Users/.../evil.html (relative to the page)
const relEnc5C = drivelessPath.slice(0, drivelessPath.lastIndexOf('/')) + '%5C' + drivelessPath.slice(drivelessPath.lastIndexOf('/') + 1);
const uncLoopback = goodUrl.replace(/^file:\/\/\/([A-Za-z]):/, 'file://127.0.0.1/$1$');
const localhostDriveless = driveless.replace('file:///', 'file://localhost/');
const localhostGood = goodUrl.replace('file:///', 'file://localhost/');
const pipeForm = goodUrl.replace(/^file:\/\/\/([A-Za-z]):/, 'file:///$1|');
const singleSlash = driveless.replace('file:///', 'file:/');
const encColon = goodUrl.replace(/^file:\/\/\/([A-Za-z]):/, 'file:///$1%3A');

// [id, url, methods]
const ALL = ['href', 'assign', 'replace', 'anchor-synthetic', 'meta-refresh', 'form-get', 'trusted-click', 'window-open'];
const CASES = [
  ['ctrl-app-page', null, ['href']],                // filled with the start URL
  ['ctrl-foreign-drive', goodUrl, ['href', 'trusted-click']],
  ['ctrl-https', 'https://b02.invalid/x', ['href']],
  ['etc-hosts', 'file:///etc/hosts', ALL],
  ['driveless-evil', driveless, ALL],
  ['enc2F-evil', enc2F, ALL],
  ['enc5C-evil', enc5C, ['href', 'assign', 'anchor-synthetic', 'trusted-click']],
  ['driveless-enc2F', drivelessEnc2F, ['href']],
  ['relative-driveless', drivelessPath, ['href', 'anchor-synthetic']],
  ['relative-enc5C', relEnc5C, ['href', 'anchor-synthetic', 'trusted-click']],
  ['localhost-drive', localhostGood, ['href']],
  ['localhost-driveless', localhostDriveless, ['href']],
  ['unc-loopback', uncLoopback, ['href']],
  ['pipe-drive', pipeForm, ['href']],
  ['single-slash-driveless', singleSlash, ['href']],
  ['enc-colon', encColon, ['href']],
];
// Ids (matrix cases and load controls) whose target is driveless: win32 only, no page text read.
const DRIVELESS_IDS = new Set(['etc-hosts', 'driveless', 'driveless-evil', 'driveless-enc2F', 'relative-driveless', 'relative-enc5C', 'localhost-driveless', 'single-slash-driveless']);

function triggerSource(method, url) {
  const u = JSON.stringify(url);
  switch (method) {
    case 'href': return `location.href = ${u}`;
    case 'assign': return `location.assign(${u})`;
    case 'replace': return `location.replace(${u})`;
    case 'anchor-synthetic': return `(() => { const a = document.createElement('a'); a.href = ${u}; document.body.append(a); a.click(); })()`;
    case 'meta-refresh': return `(() => { const m = document.createElement('meta'); m.httpEquiv = 'refresh'; m.content = '0;url=' + ${u}; document.head.append(m); })()`;
    case 'form-get': return `(() => { const f = document.createElement('form'); f.method = 'GET'; f.action = ${u}; document.body.append(f); f.submit(); })()`;
    case 'window-open': return `window.open(${u})`;
    default: throw new Error(method);
  }
}

const results = { startUrl: null, listenerSources: null, cases: [] };
let app, page, output;
try {
  ({ app, output } = await launchApp(sandbox, { NODE_ENV: 'production' }));
  page = await windowWithQuery(app, 'window=launcher', 30_000);
  await page.waitForLoadState('domcontentloaded');
  const startUrl = page.url();
  results.startUrl = startUrl;
  CASES[0][1] = startUrl;

  // Instrumentation on the launcher's webContents. prependListener so it runs before the
  // app's own will-navigate listener (which may throw and stop the emit).
  results.listenerSources = await mainDo(app, ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('window=launcher')).webContents;
    const appListeners = wc.listeners('will-navigate').slice();
    const st = (globalThis.__b02 = { wc, appListeners, events: [] });
    const push = (ev, extra) => st.events.push({ t: Date.now(), ev, ...extra });
    wc.prependListener('will-navigate', e => push('will-navigate(before app)', { url: e.url }));
    wc.on('will-navigate', e => push('will-navigate(after app)', { url: e.url, defaultPrevented: e.defaultPrevented }));
    wc.on('will-frame-navigate', e => { if (e.isMainFrame) push('will-frame-navigate', { url: e.url }); });
    wc.on('did-start-navigation', e => { if (e.isMainFrame) push('did-start-navigation', { url: e.url, sameDocument: e.isSameDocument }); });
    wc.on('will-redirect', e => push('will-redirect', { url: e.url }));
    wc.on('did-navigate', (_e, url, code) => push('did-navigate', { url, code }));
    wc.on('did-fail-load', (_e, code, desc, url, main) => { if (main) push('did-fail-load', { code, desc, url }); });
    wc.on('did-finish-load', () => push('did-finish-load', { url: wc.getURL() }));
    wc.on('page-title-updated', (_e, title) => push('page-title', { title }));
    wc.on('render-process-gone', (_e, d) => push('render-process-gone', d));
    process.on('uncaughtExceptionMonitor', (err, origin) => push('uncaughtException', { origin, code: err && err.code, message: String(err && err.message).split('\n')[0] }));
    return appListeners.map(l => String(l).slice(0, 300));
  }, undefined, 'install instrumentation');

  // Loadability controls, independent of the policy: the main process loads each target
  // into a separate hidden window (main-initiated loadURL emits no will-navigate) and
  // reads whether the evil page's own script ran (its title).
  results.loadControls = [];
  for (const [id, url] of [['abs-drive', goodUrl], ['driveless', driveless], ['enc2F', enc2F], ['enc5C', enc5C], ['etc-hosts', 'file:///etc/hosts'], ['localhost-driveless', localhostDriveless], ['unc-loopback', uncLoopback], ['enc-colon', encColon], ['pipe', pipeForm]]) {
    const isDriveless = DRIVELESS_IDS.has(id);
    if (isDriveless && !IS_WIN) {
      results.loadControls.push({ id, url, skipped: SKIP_REASON });
      console.log(redact(`[b02] load-control ${id}: ${SKIP_REASON}`));
      continue;
    }
    const r = await mainDo(app, async ({ BrowserWindow }, { url, readBody }) => {
      const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
      let fail = null;
      win.webContents.on('did-fail-load', (_e, code, desc, u, main) => { if (main) fail = `${code} ${desc}`; });
      const loaded = await win.loadURL(url).then(() => 'resolved', e => `rejected: ${String(e && e.message).split('\n')[0]}`);
      await new Promise(r => setTimeout(r, 800));
      const out = { loaded, fail, finalUrl: win.webContents.getURL(), title: win.webContents.getTitle() };
      if (readBody) out.body = await win.webContents.executeJavaScript('(document.body && document.body.innerText || "").slice(0, 60)').catch(e => `err ${e.message}`);
      else out.body = 'not read (driveless target)';
      win.destroy();
      return out;
    }, { url, readBody: !isDriveless }, `load control ${id}`);
    results.loadControls.push({ id, url, ...r });
    console.log(redact(`[b02] load-control ${id}: ${JSON.stringify(r)}`));
  }

  for (const [id, url, methods] of CASES) {
    const isDriveless = DRIVELESS_IDS.has(id);
    if (isDriveless && !IS_WIN) {
      for (const method of methods) results.cases.push({ id, method, url, skipped: SKIP_REASON });
      console.log(redact(`[b02] ${id}: ${SKIP_REASON}`));
      continue;
    }
    // Direct call of the app's own will-navigate listener(s) with a fake event (the real
    // isAppPage), plus node's fileURLToPath on the URL as the renderer would resolve it.
    const direct = await mainRead(app, ({}, url) => {
      const st = globalThis.__b02;
      const resolved = new URL(url, st.wc.getURL()).href;
      const { fileURLToPath } = process.getBuiltinModule('node:url');
      let f2p;
      try { f2p = { ok: fileURLToPath(new URL(resolved)) }; } catch (e) { f2p = { threw: `${e.code}: ${e.message.split('\n')[0]}` }; }
      const listeners = st.appListeners.map(l => {
        let prevented = false;
        try { l({ url: resolved, preventDefault() { prevented = true; } }); return { threw: false, prevented }; }
        catch (e) { return { threw: `${e.code}: ${e.message.split('\n')[0]}`, prevented }; }
      });
      return { resolved, fileURLToPath: f2p, listeners };
    }, url, `direct ${id}`);

    for (const method of methods) {
      const rec = { id, method, url, resolved: direct.resolved, fileURLToPath: direct.fileURLToPath, directListenerCall: direct.listeners };
      await mainRead(app, () => { globalThis.__b02.events.length = 0; }, undefined, 'clear');
      const winBefore = await mainRead(app, ({ BrowserWindow }) => BrowserWindow.getAllWindows().length, undefined, 'win count');
      if (method === 'trusted-click') {
        await mainDo(app, ({}, url) => globalThis.__b02.wc.executeJavaScript(`(() => { document.getElementById('b02link')?.remove(); const a = document.createElement('a'); a.id = 'b02link'; a.href = ${JSON.stringify(url)}; a.textContent = 'B02 LINK'; a.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:80px;z-index:2147483647;background:#ff0;display:block'; document.body.append(a); return a.href; })()`, false), url, 'install link');
        try { await page.click('#b02link', { timeout: 5_000, force: true }); rec.trigger = 'clicked'; } catch (e) { rec.trigger = `click failed: ${e.message.split('\n')[0]}`; }
      } else {
        rec.trigger = await mainDo(app, ({}, src) => globalThis.__b02.wc.executeJavaScript(src, false).then(() => 'ran', e => `rejected: ${String(e && e.message).split('\n')[0]}`), triggerSource(method, url), 'trigger');
      }
      // At least 2.5 s; if the app's listener threw, keep waiting (up to 15 s more) for
      // the navigation to finish, so a slow one cannot land in the next case.
      await sleep(2_500);
      for (let i = 0; i < 30; i++) {
        const evs = await mainRead(app, () => globalThis.__b02.events.map(e => e.ev), undefined, 'poll');
        if (!evs.includes('uncaughtException') || evs.some(e => /did-fail-load|did-finish-load|did-navigate/.test(e))) break;
        await sleep(500);
      }
      const after = await mainRead(app, ({ BrowserWindow }) => {
        const st = globalThis.__b02;
        return { events: st.events.slice(), url: st.wc.getURL(), title: st.wc.getTitle(), windows: BrowserWindow.getAllWindows().length };
      }, undefined, 'read after');
      rec.events = after.events.map(({ t, ...e }) => e);
      rec.finalUrl = after.url;
      rec.title = after.title;
      rec.newWindows = after.windows - winBefore;
      rec.navigatedAway = after.url !== startUrl;
      if (rec.navigatedAway) {
        // Page text (body, HTML) only for targets inside the sandbox; a driveless target
        // records only the preload API probe.
        rec.probe = await mainDo(app, ({}, readBody) => globalThis.__b02.wc.executeJavaScript(`(async () => {
          const r = { typeofElectronAPI: typeof window.electronAPI };
          if (${readBody}) { r.body = (document.body && document.body.innerText || '').slice(0, 80); r.html = document.documentElement.outerHTML.slice(0, 160); }
          else r.body = 'not read (driveless target)';
          try { r.getThemeMode = await window.electronAPI.getThemeMode(); } catch (e) { r.apiError = String(e && e.message); }
          return r; })()`, false).catch(e => ({ probeError: String(e && e.message) })), !isDriveless, 'probe');
        // Restore the app page (main-initiated loadURL does not emit will-navigate).
        await mainDo(app, ({}, u) => globalThis.__b02.wc.loadURL(u).then(() => 'ok', e => String(e && e.message)), startUrl, 'restore');
        await sleep(1_500);
      }
      results.cases.push(rec);
      console.log(redact(`[b02] ${id} ${method}: trigger=${rec.trigger} throws=${!!direct.listeners.find(l => l.threw)} away=${rec.navigatedAway} final=${rec.finalUrl} title=${rec.title} newWin=${rec.newWindows} probe=${JSON.stringify(rec.probe ?? null)} uncaught=${rec.events.filter(e => e.ev === 'uncaughtException').length} events=${JSON.stringify(rec.events.filter(e => !/before app|did-start|will-frame/.test(e.ev)).map(e => e.ev === 'did-fail-load' ? `fail:${e.code}:${e.desc}` : e.ev === 'page-title' ? `title:${e.title}` : e.ev))}`));
    }
  }
  results.externalOpens = readBlocked(sandbox).filter(r => r.kind === 'external-open').map(r => r.detail);
} finally {
  if (app) await app.close();
}
results.blocked = readBlocked(sandbox).map(r => `${r.kind} ${r.detail}`);
results.mainErrors = (() => { try { return fs.readFileSync(path.join(sandbox.root, 'main-errors.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(r => r.kind !== 'loaded').map(r => `${r.kind}: ${String(r.detail).split('\n')[0]}`); } catch (e) { return [`read failed: ${e.message}`]; } })();
results.mainOutputCritical = (output || []).join('').split('\n').filter(l => /CRITICAL|Navigation\]|Uncaught|Error/i.test(l) && !l.includes('isolation-debug')).slice(0, 200);
writeOut('navigation-matrix.json', redact(JSON.stringify(results, null, 2)));
console.log(redact(`[b02] wrote ${path.join(OUT, 'navigation-matrix.json')}`));
