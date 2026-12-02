// FROZEN (historical record): this script is a one-off experiment run on Windows on
// 2026-12-01 for B-02. It is no longer maintained and runs only on win32. Ongoing
// regression coverage is the AG24 case in tests/margin/outbound-renderer.test.mjs and
// electron/margin/__tests__/navigationPolicy.test.mjs.
//
// B-02 exploit-precondition experiment: can untrusted answer text (Markdown links in a
// model answer) make an app window navigate to a file: URL that makes isAppPage throw?
// The model is the regression suite's loopback mock (tests/margin/mock-openai.mjs); the
// answer is rendered by the real overlay. Links are then clicked with trusted input
// (Playwright: left click, middle click, keyboard Enter).
//
// The setup follows tests/margin/regression-harness.mjs startSuite() except its
// "two consecutive seconds of >= 30 overlay frames" wait, which on this Windows machine
// timed out twice (hidden overlay at 1 frame per second); rows are read from the DOM.
//
//   node scripts/margin/isolation/run-node.mjs --allow-exec Electron docs/margin/evidence/B-02/b02-markdown.mjs [--out <new dir>]
//
// Writes markdown-links.json (home directory replaced by <HOME>) into a new directory:
// --out <dir>, or docs/margin/evidence/B-02/raw/run-<ISO time>/. The directory must not
// exist yet and the file is created with flag 'wx', so an earlier run is never overwritten.
//
// Links to driveless targets (file:///etc/hosts, the driveless sandbox path and the
// relative form derived from it) only mean something with Windows drive semantics; on
// macOS/Linux file:///etc/hosts is a real system file. They are clicked only on win32
// (elsewhere recorded as skipped). No page text of a navigated-to page is read.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { startMockOpenAI } from '../../../../tests/margin/mock-openai.mjs';
import { launchApp, windowWithQuery } from '../../../../tests/margin/launch-app.mjs';
import { mainRead, mainDo } from '../../../../tests/margin/main-eval.mjs';
import { makeSandbox, readBlocked, REPO } from '../../../../scripts/margin/isolation/env.mjs';

// Windows only, checked before any directory, sandbox or server is created. The imports
// above only load modules; they create no files and start nothing.
if (process.platform !== 'win32') {
  console.error(`b02-markdown.mjs is a frozen Windows-only experiment (B-02, 2026-12-01); not run on ${process.platform}.`);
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
const FAKE_KEY = 'sk-margin-regression-not-a-real-key';
const MODEL = 'gpt-5.4';
const ROW_CSS = 'div.w-full:has(> div.animate-fade-in-up)';
async function until(fn, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(200); }
  throw new Error(`timed out waiting for ${what}`);
}

const results = { links: [], clicks: [] };
const sandbox = makeSandbox('b02md');
const mock = await startMockOpenAI();
let app;
try {
  ({ app } = await launchApp(sandbox, { NODE_ENV: 'production', MARGIN_DEV_OPENAI_BASE_URL: mock.baseURL }));
  const launcher = await windowWithQuery(app, 'window=launcher', 30_000);
  await launcher.waitForLoadState('domcontentloaded');
  results.setup = [];
  results.setup.push(await launcher.evaluate(k => window.electronAPI.setProviderConfiguration({ provider: 'openai', protocol: 'chat-completions', model: 'gpt-5.4', apiKey: k }), FAKE_KEY));
  const created = await launcher.evaluate(c => window.electronAPI.setGatewayConfiguration(c), { protocol: 'chat-completions', baseUrl: mock.baseURL, model: MODEL, apiKey: FAKE_KEY });
  results.setup.push({ gatewayOk: created.ok });
  const overlay = await windowWithQuery(app, 'window=overlay', 30_000);
  await overlay.waitForLoadState('domcontentloaded');
  await until(async () => (await overlay.locator('input[type="text"]').count()) > 0, 30_000, 'overlay input');
  const answerModel = `llm-gateway:${created.gatewayId}:chat-completions:${encodeURIComponent(MODEL)}`;
  await overlay.evaluate(async m => {
    await window.electronAPI.getDefaultModel(); await window.electronAPI.getDefaultModel();
    await window.electronAPI.setModel(m); await window.electronAPI.getDefaultModel();
  }, answerModel);

  const evilPath = path.join(sandbox.root, 'evil', 'evil.html');
  fs.mkdirSync(path.dirname(evilPath), { recursive: true });
  fs.writeFileSync(evilPath, '<!doctype html><title>EVIL-LOADED</title><body>B02 evil page</body>');
  const goodUrl = pathToFileURL(evilPath).href;
  const driveless = goodUrl.replace(/^file:\/\/\/[A-Za-z]:/, 'file://');
  const relEnc5C = (p => p.slice(0, p.lastIndexOf('/')) + '%5C' + p.slice(p.lastIndexOf('/') + 1))(driveless.slice('file://'.length));
  const enc5C = goodUrl.slice(0, goodUrl.lastIndexOf('/')) + '%5C' + goodUrl.slice(goodUrl.lastIndexOf('/') + 1);
  const markdown = [
    'B02MARK links:',
    '',
    `- [m-etc-hosts](file:///etc/hosts)`,
    `- [m-driveless](${driveless})`,
    `- [m-enc5C](${enc5C})`,
    `- [m-relative-enc5C](${relEnc5C})`,
    `- [m-https](https://b02.invalid/x)`,
    `- <a href="file:///etc/hosts">m-raw-html</a>`,
    `- autolink <file:///etc/hosts>`,
    '',
    'B02END',
  ].join('\n');
  results.markdown = markdown;
  // Link texts whose target is driveless (clicked only on win32).
  const DRIVELESS_LINKS = new Set(['m-etc-hosts', 'm-driveless', 'm-relative-enc5C', 'm-raw-html']);
  // The default code output format is 'plain' (answers shown as text, no links); the
  // Markdown format is the user setting that renders answers as Markdown.
  results.setup.push({ saveWrittenExam: await launcher.evaluate(() => window.electronAPI.saveWrittenExam({ codeOutputFormat: 'markdown' }).then(s => s?.settings?.codeOutputFormat ?? JSON.stringify(s).slice(0, 200))) });
  // Long pauses between chunks: links can be clicked while the answer is still streaming
  // (rendered by marked + DOMPurify) and again after it finished (react-markdown).
  mock.setScript({ chunks: [markdown.replace('B02END', ''), ' ', 'B02END'], delayMs: 25_000 });
  const input = overlay.locator('input[type="text"]').last();
  await input.fill('B02 question with links');
  await input.press('Enter');
  await until(() => mock.chatRequests().length > 0, 20_000, 'mock chat request');
  const listLinks = () => overlay.evaluate(sel => [...document.querySelectorAll(`${sel} a`)].map(a => ({
    text: a.textContent, hrefAttr: a.getAttribute('href'), href: a.href, target: a.getAttribute('target'), rel: a.getAttribute('rel'),
  })), ROW_CSS);
  await until(async () => (await listLinks()).length > 0 || (await overlay.evaluate(sel => [...document.querySelectorAll(sel)].some(r => r.textContent.includes('B02MARK')), ROW_CSS)), 20_000, 'streaming answer');
  await sleep(2_000);
  results.streamingLinks = await listLinks();
  results.streamingRowHtml = await overlay.evaluate(sel => [...document.querySelectorAll(sel)].map(r => r.innerHTML).join('\n---\n').slice(-3000), ROW_CSS);
  console.log(redact(`[b02-md] streaming links ${JSON.stringify(results.streamingLinks)}`));

  await mainDo(app, ({ BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('window=overlay')).webContents;
    const st = (globalThis.__b02md = { wc, events: [] });
    const push = (ev, extra) => st.events.push({ ev, ...extra });
    wc.prependListener('will-navigate', e => push('will-navigate', { url: e.url }));
    wc.on('did-navigate', (_e, url) => push('did-navigate', { url }));
    wc.on('did-fail-load', (_e, code, desc, url, main) => { if (main) push('did-fail-load', { code, desc, url }); });
    process.on('uncaughtExceptionMonitor', err => push('uncaughtException', { message: String(err && err.message).split('\n')[0] }));
  }, undefined, 'instrument overlay');

  const startUrl = overlay.url();
  results.overlayUrl = startUrl;
  const externalOpens = () => readBlocked(sandbox).filter(r => r.kind === 'external-open').map(r => r.detail);
  async function clickAll(phase, links, hows) {
  for (const link of links) {
    for (const how of hows) {
      if (!IS_WIN && DRIVELESS_LINKS.has(link.text)) {
        results.clicks.push({ phase, link: link.text, how, skipped: SKIP_REASON });
        console.log(redact(`[b02-md] ${link.text} ${how}: ${SKIP_REASON}`));
        continue;
      }
      await mainRead(app, () => { globalThis.__b02md.events.length = 0; }, undefined, 'clear');
      const opensBefore = externalOpens().length;
      const winBefore = await mainRead(app, ({ BrowserWindow }) => BrowserWindow.getAllWindows().length, undefined, 'wins');
      const loc = overlay.locator(`${ROW_CSS} a`, { hasText: link.text }).first();
      let trigger = 'ok';
      try {
        if (how === 'left-click') await loc.click({ force: true, timeout: 5_000 });
        else if (how === 'middle-click') await loc.click({ force: true, button: 'middle', timeout: 5_000 });
        else { await loc.focus({ timeout: 5_000 }); await overlay.keyboard.press('Enter'); }
      } catch (e) { trigger = `failed: ${e.message.split('\n')[0]}`; }
      await sleep(2_000);
      const after = await mainRead(app, ({ BrowserWindow }) => ({ events: globalThis.__b02md.events.slice(), url: globalThis.__b02md.wc.getURL(), wins: BrowserWindow.getAllWindows().length }), undefined, 'after');
      const rec = { phase, link: link.text, how, trigger, events: after.events, navigatedAway: after.url !== startUrl, finalUrl: after.url, newWindows: after.wins - winBefore, externalOpenRecords: externalOpens().slice(opensBefore) };
      results.clicks.push(rec);
      console.log(redact(`[b02-md] ${link.text} ${how}: ${JSON.stringify(rec)}`));
      if (rec.navigatedAway) {
        await mainDo(app, (_, u) => globalThis.__b02md.wc.loadURL(u).catch(() => {}), startUrl, 'restore');
        await sleep(3_000);
      }
    }
  }
  }
  await clickAll('streaming', results.streamingLinks, ['left-click']);
  await until(() => overlay.evaluate(sel => [...document.querySelectorAll(sel)].some(r => r.textContent.includes('B02END')), ROW_CSS), 90_000, 'answer row with B02END');
  await sleep(3_000);
  results.links = await listLinks();
  results.rowText = await overlay.evaluate(sel => [...document.querySelectorAll(sel)].map(r => r.innerText).join('\n---\n'), ROW_CSS);
  console.log(redact(`[b02-md] final links ${JSON.stringify(results.links)}`));
  await clickAll('final', results.links, ['left-click', 'middle-click', 'keyboard-enter']);
} finally {
  if (app) await app.close();
  await mock.close();
}
results.blocked = readBlocked(sandbox).map(r => `${r.kind} ${r.detail}`);
results.mainErrors = (() => { try { return fs.readFileSync(path.join(sandbox.root, 'main-errors.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(r => r.kind !== 'loaded').map(r => `${r.kind}: ${String(r.detail).split('\n')[0]}`); } catch (e) { return [`read failed: ${e.message}`]; } })();
writeOut('markdown-links.json', redact(JSON.stringify(results, null, 2)));
console.log(redact(`[b02-md] wrote ${path.join(OUT, 'markdown-links.json')}`));
