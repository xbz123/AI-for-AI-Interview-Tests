import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { REPO } from '../../../scripts/margin/isolation/env.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');

// Mirror the built layout: app.getAppPath() is APP_ROOT and the compiled main
// process runs from <APP_ROOT>/dist-electron/electron, so both `__dirname`-based and
// `app.getAppPath()`-based paths must land on the same packaged page.
const APP_ROOT = REPO;
const BUILT_DIR = path.join(APP_ROOT, 'dist-electron', 'electron');
const BUNDLED_URL = `file://${path.join(APP_ROOT, 'dist', 'index.html')}`;
const PRELOAD = path.join(BUILT_DIR, 'preload.js');

// B-03: every window that main.ts creates or pre-builds at startup must load the
// bundled page unless this is an unpackaged development run. The real modules are
// loaded with a fake electron; BrowserWindow records what loadURL actually got.

// A do-nothing object: any property is a callable stub that returns another stub.
// `then` stays undefined so an awaited stub does not hang.
function stub() {
  const fn = function () { return stub(); };
  return new Proxy(fn, {
    get(target, prop) {
      if (prop === 'then') return undefined;
      if (prop === Symbol.toPrimitive) return () => 0;
      return stub();
    },
  });
}

function fakeElectron({ packaged, loaded }) {
  const display = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1 };
  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.bounds = { x: options.x ?? 0, y: options.y ?? 0, width: options.width ?? 1, height: options.height ?? 1 };
      this.webContents = stub();
      return new Proxy(this, {
        get(target, prop) {
          if (prop in target) return target[prop];
          if (prop === 'then') return undefined;
          return () => stub();
        },
      });
    }
    loadURL(url) { loaded.push({ url, preload: this.options.webPreferences?.preload }); return Promise.resolve(); }
    isDestroyed() { return false; }
    getBounds() { return { ...this.bounds }; }
    setBounds(b) { Object.assign(this.bounds, b); }
    getContentSize() { return [this.bounds.width, this.bounds.height]; }
    on() { return this; }
    once() { return this; }
  }
  return {
    app: {
      isPackaged: packaged,
      getAppPath: () => APP_ROOT,
      on: () => {},
      getPath: () => path.join(REPO, '.no-user-data'),
    },
    BrowserWindow,
    screen: {
      getPrimaryDisplay: () => display,
      getAllDisplays: () => [display],
      getDisplayMatching: () => display,
      getDisplayNearestPoint: () => display,
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    },
    ipcMain: { on: () => {}, removeListener: () => {}, handle: () => {} },
    Menu: stub(),
  };
}

function load(relative, { packaged, env, platform, loaded }) {
  const file = path.join(REPO, relative);
  const source = fs.readFileSync(file, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const electron = fakeElectron({ packaged, loaded });
  vm.runInNewContext(output, {
    module, exports: module.exports, URL, Promise, setTimeout, clearTimeout, setImmediate,
    __dirname: BUILT_DIR, __filename: path.join(BUILT_DIR, path.basename(file, '.ts') + '.js'),
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    process: { env: { NODE_ENV: env }, platform, execPath: '/usr/bin/electron', resourcesPath: '/resources' },
    require(id) {
      if (id === 'electron') return electron;
      if (id === 'node:path' || id === 'path') return path;
      if (id === './margin/appIdentity') return { APP_IDENTITY: { name: 'Margin Test', variant: 'dev', appId: 'test' } };
      // Other app modules (KeybindManager, mainStrings, native loader…) are not
      // needed for window creation; hand out inert stubs.
      return stub();
    },
  });
  return module.exports;
}

const appState = {
  getDisguiseName: () => 'Margin Test',
  getDisguiseIconPath: () => undefined,
  getDisguise: () => 'none',
  reportProtectionFailure() {},
  getUndetectable: () => false,
};

// Calls the same entry points main.ts uses at startup and returns {role: url}.
function startupUrls(options) {
  const urls = {};
  const capture = (role, build, relative) => {
    const loaded = [];
    const exports = load(relative, { ...options, loaded });
    build(exports);
    for (const entry of loaded) {
      const windowParam = new URL(entry.url).searchParams.get('window');
      (urls[role] ??= []).push({ url: entry.url, windowParam, preload: entry.preload });
    }
  };
  capture('launcher+overlay', ({ WindowHelper }) => new WindowHelper(appState).createWindow(), 'electron/WindowHelper.ts');
  capture('settings', ({ SettingsWindowHelper }) => new SettingsWindowHelper().preloadWindow(), 'electron/SettingsWindowHelper.ts');
  capture('model-selector', ({ ModelSelectorWindowHelper }) => new ModelSelectorWindowHelper().preloadWindow(), 'electron/ModelSelectorWindowHelper.ts');
  capture('cropper', ({ CropperWindowHelper }) => new CropperWindowHelper().preload(), 'electron/CropperWindowHelper.ts');
  return [...urls['launcher+overlay'], ...urls.settings, ...urls['model-selector'], ...urls.cropper];
}

const ROLES = ['launcher', 'overlay', 'settings', 'model-selector', 'cropper'];

function assertBundled(entries, label) {
  assert.deepEqual(entries.map(e => e.windowParam), ROLES, `${label}: every startup window loaded once with its role`);
  // Compare the raw string before the query/hash exactly with what the product
  // code builds, so a page outside the app (or a dev URL) cannot slip through.
  // Collect every offending window so a failure names all of them at once.
  const notBundled = entries.filter(entry => entry.url.split(/[?#]/)[0] !== BUNDLED_URL)
    .map(entry => `${entry.windowParam} -> ${entry.url} (expected ${BUNDLED_URL})`);
  assert.deepEqual(notBundled, [], `${label}: windows not loading the bundled page`);
  const wrongPreload = entries.filter(entry => entry.preload !== PRELOAD)
    .map(entry => `${entry.windowParam} -> ${entry.preload} (expected ${PRELOAD})`);
  assert.deepEqual(wrongPreload, [], `${label}: windows without the built preload bridge`);
}

for (const platform of ['darwin', 'win32']) {
  test(`${platform}: a packaged app started with NODE_ENV=development still loads the bundled page in all five windows`, () => {
    assertBundled(startupUrls({ packaged: true, env: 'development', platform }), 'packaged+development');
  });

  test(`${platform}: an unpackaged development run loads the dev server in all five windows`, () => {
    const entries = startupUrls({ packaged: false, env: 'development', platform });
    assert.deepEqual(entries.map(e => e.windowParam), ROLES);
    for (const entry of entries) {
      const url = new URL(entry.url);
      assert.equal(url.origin, 'http://localhost:5180', `${entry.windowParam} loaded ${entry.url}`);
    }
  });

  test(`${platform}: an unpackaged production run loads the bundled page in all five windows`, () => {
    assertBundled(startupUrls({ packaged: false, env: 'production', platform }), 'unpackaged+production');
  });
}
