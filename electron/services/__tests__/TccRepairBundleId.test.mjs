// B-01: the registered repair-tcc-permissions handler resets TCC for this app's own
// bundle id. Packaged builds use the build identity (APP_IDENTITY.appId); unpackaged
// dev runs use the stock Electron binary's id. execFile is a stub: no system command runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import util from 'node:util';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = fs.readFileSync(path.resolve(import.meta.dirname, '../../ipcHandlers.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
const quiet = { log() {}, warn() {}, error() {} };
const IDENTITY = { variant: 'test', name: 'Synthetic', appId: 'io.example.synthetic-test' };

function repairHandler(isPackaged) {
  const callbacks = new Map(); const calls = [];
  const execFile = (...args) => { calls.push(args.slice(0, 2)); args.at(-1)(null, '', ''); };
  execFile[util.promisify.custom] = async (...args) => { calls.push(args.slice(0, 2)); return { stdout: '', stderr: '' }; };
  const module = { exports: {} };
  vm.runInNewContext(compiled, { module, exports: module.exports, console: quiet, process: { env: { NODE_ENV: 'test' }, platform: 'darwin' }, AbortController,
    require(id) {
      if (id === 'electron') return { app: { isPackaged, getPath: () => os.tmpdir() }, ipcMain: { removeHandler() {}, handle: (name, callback) => callbacks.set(name, callback), removeAllListeners() {}, on() {} } };
      if (id === 'child_process' || id === 'node:child_process') return { execFile, exec() { throw Error('exec stubbed'); }, spawn() { throw Error('spawn stubbed'); } };
      if (id === 'util' || id === 'node:util') return util;
      if (id === './margin/appIdentity') return { APP_IDENTITY: IDENTITY };
      if (id === './ipc/sttHandlers') return { registerDomesticSttHandlers() {} };
      if (id === './ipc/networkProxyHandlers') return { registerNetworkProxyHandlers() {} };
      if (id === './ipc/localContextHandlers') return { registerLocalContextHandlers() {} };
      if (id === './ipc/speechActions') return require('../../../dist-electron/electron/ipc/speechActions.js');
      if (id === './direct-assist/errors') return require('../../../dist-electron/electron/direct-assist/errors.js');
      if (id === './llm/scenarioPrompts') return require('../../../dist-electron/electron/llm/scenarioPrompts.js');
      if (['fs', 'os', 'path', 'crypto'].includes(id)) return require(id);
      return {};
    },
  });
  module.exports.initializeIpcHandlers({ processingHelper: { getLLMHelper: () => ({}) }, getIntelligenceManager: () => ({}) });
  return { invoke: () => callbacks.get('repair-tcc-permissions')({}), calls };
}

for (const [label, isPackaged, bundleId] of [['packaged build resets the current identity appId', true, IDENTITY.appId], ['dev build resets com.github.Electron', false, 'com.github.Electron']]) {
  test(`B-01 ${label}`, async () => {
    const { invoke, calls } = repairHandler(isPackaged);
    const result = await invoke();
    assert.equal(result.ok, true);
    assert.equal(result.bundleId, bundleId);
    // JSON copy: the argv arrays come from the vm realm.
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
      ['/usr/bin/tccutil', ['reset', 'Microphone', bundleId]],
      ['/usr/bin/tccutil', ['reset', 'ScreenCapture', bundleId]],
    ]);
  });
}
