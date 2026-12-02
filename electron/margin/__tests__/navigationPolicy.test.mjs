import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { REPO } from '../../../scripts/margin/isolation/env.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');

// Replaces the source-string checks of the old open-external allowlist with the
// behaviour of the shared rule. The real-window wiring is checked by the
// outbound-renderer gate (tests/margin/outbound-renderer.test.mjs).
// The module uses the host's path and fileURLToPath, so the app path has a drive on Windows.
const WIN = process.platform === 'win32';
const APP_PATH = WIN ? 'C:\\temp\\resources\\app.asar' : '/Applications/temp.app/Contents/Resources/app.asar';
const APP_URL = WIN ? 'file:///C:/temp/resources/app.asar' : 'file:///Applications/temp.app/Contents/Resources/app.asar';

function policy({ packaged = true, env = 'production', platform = 'darwin', fail = false, envThrows = false } = {}) {
  const opened = [];
  const warnings = [];
  const created = [];
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(REPO, 'electron/services/navigationPolicy.ts'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText, {
    module, exports: module.exports, URL,
    console: { warn: (...args) => warnings.push(args) },
    process: { get env() { if (envThrows) throw Error('synthetic'); return { NODE_ENV: env }; }, platform },
    require(id) {
      if (id === 'electron') return {
        app: {
          getAppPath: () => APP_PATH, isPackaged: packaged,
          on: (name, listener) => { if (name === 'web-contents-created') created.push(listener); },
        },
        shell: { openExternal: async url => { if (fail) throw Error('synthetic'); opened.push(url); } },
      };
      return require(id);
    },
  });
  return { ...module.exports, opened, warnings, created };
}

test('only the bundled page counts as the app page; the dev origin only in an unpackaged dev run', () => {
  const p = policy();
  assert.equal(p.isAppPage(`${APP_URL}/dist/index.html?window=launcher#x`), true);
  assert.equal(p.isAppPage(`${APP_URL}/dist/../dist/index.html`), true);
  for (const url of ['file:///etc/hosts', `${APP_URL}/dist/other.html`,
    'http://localhost:5180/', 'https://example.com/', 'data:text/html,x', 'not a url']) assert.equal(p.isAppPage(url), false, url);
  // B-02: file URLs that fileURLToPath rejects (no drive on Windows, encoded / or \) are
  // not the app page, and the check does not throw.
  for (const url of ['file:///etc/hosts', 'file://localhost/etc/hosts', 'file:///temp/resources/app.asar/dist/index.html',
    `${APP_URL}/dist%2Findex.html`, `${APP_URL}/dist%5Cindex.html`]) {
    let result;
    assert.doesNotThrow(() => { result = p.isAppPage(url); }, url);
    assert.equal(result, false, url);
  }
  assert.equal(policy({ packaged: false, env: 'development' }).isAppPage('http://localhost:5180/?window=overlay'), true);
  assert.equal(policy({ packaged: true, env: 'development' }).isAppPage('http://localhost:5180/'), false);
  assert.equal(policy({ packaged: false, env: 'production' }).isAppPage('http://localhost:5180/'), false);
  assert.equal(policy({ packaged: false, env: 'development' }).isAppPage('http://localhost:5181/'), false);
});

test('links open externally only for https without userinfo, or macOS settings on macOS', async () => {
  const p = policy();
  for (const url of ['https://console.groq.com/keys', 'x-apple.systempreferences:com.apple.preference.security']) {
    assert.equal(await p.openExternalLink(url), true, url);
  }
  for (const url of ['http://example.com/', 'file:///etc/hosts', 'mailto:a@example.com', 'javascript:alert(1)',
    'https://user:pass@example.com/', 'https://user@example.com/', 'ms-windows-store://x', 'not a url', '']) {
    assert.equal(await p.openExternalLink(url), false, url);
  }
  assert.deepEqual(p.opened, ['https://console.groq.com/keys', 'x-apple.systempreferences:com.apple.preference.security']);
  assert.ok(p.warnings.every(args => args.every(arg => !String(arg).includes('example'))), 'refused URLs are not logged');
  const windows = policy({ platform: 'win32' });
  assert.equal(await windows.openExternalLink('x-apple.systempreferences:com.apple.preference.security'), false, 'issue #252');
  assert.equal(await policy({ fail: true }).openExternalLink('https://example.com/'), false, 'a shell failure is reported, not thrown');
});

test('window.open and navigation away from the app page are refused without opening the browser', async () => {
  const p = policy();
  p.installNavigationPolicy();
  const handlers = {};
  const contents = { setWindowOpenHandler: handler => { handlers.open = handler; }, on: (name, listener) => { handlers[name] = listener; } };
  for (const listener of p.created) listener({}, contents);
  for (const url of ['https://links.example/opened', 'x-apple.systempreferences:com.apple.preference.security']) {
    assert.equal(handlers.open({ url, disposition: 'foreground-tab' }).action, 'deny', url);
    let prevented = false;
    handlers['will-navigate']({ url, preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true, url);
  }
  let appPagePrevented = false;
  handlers['will-navigate']({ url: `${APP_URL}/dist/index.html?window=overlay`, preventDefault: () => { appPagePrevented = true; } });
  assert.equal(appPagePrevented, false, 'the app page itself still loads');
  for (const url of ['file:///etc/hosts', 'file://localhost/etc/hosts', `${APP_URL}/dist%2Findex.html`]) {
    let prevented = false;
    assert.doesNotThrow(() => handlers['will-navigate']({ url, preventDefault: () => { prevented = true; } }), url);
    assert.equal(prevented, true, url);
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(p.opened, [], 'only the open-external IPC opens the browser');
  const attach = { prevented: false, preventDefault() { this.prevented = true; } };
  handlers['will-attach-webview'](attach);
  assert.equal(attach.prevented, true);
});

test('navigation is refused when the app-page check itself throws', () => {
  // Unpackaged, so isAppPage reads process.env for the dev origin; that read throws here.
  const p = policy({ packaged: false, envThrows: true });
  p.installNavigationPolicy();
  const handlers = {};
  const contents = { setWindowOpenHandler: () => {}, on: (name, listener) => { handlers[name] = listener; } };
  for (const listener of p.created) listener({}, contents);
  assert.throws(() => p.isAppPage('http://localhost:5180/'), /synthetic/, 'precondition: the check throws');
  let prevented = false;
  assert.doesNotThrow(() => handlers['will-navigate']({ url: 'http://localhost:5180/', preventDefault: () => { prevented = true; } }));
  assert.equal(prevented, true);
  assert.equal(p.warnings.length, 1);
});
