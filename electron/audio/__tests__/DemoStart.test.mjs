// Main-process wiring of a demo (practice, 演示) when the user has a real speech provider configured:
// at launch prewarmSttProviders() binds that provider to both channels, and a demo must still run on
// the script alone (product.md 练习模式: a demo reads no credentials and makes no network requests).
// Runs the production AppState methods (startMeeting, endMeeting, startPracticeChannels,
// prewarmSttProviders, createSTTProvider) on the real MeetingSttSession and ScriptedSttProvider; the
// saved provider is a synthetic Soniox whose start() stands for opening its connection.
// Run after `node scripts/build-electron.js`:
//   node scripts/margin/isolation/run-node.mjs --test electron/audio/__tests__/DemoStart.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { mainFixture } from './mainMeetingFixture.mjs';

const require = createRequire(import.meta.url);
const { parseScenario } = require('../../../dist-electron/electron/practice/scenario.js');
const { PracticeSession } = require('../../../dist-electron/electron/practice/PracticeSession.js');

const loaded = { imagePath: 'unused.png', scenario: parseScenario(JSON.stringify({
  format: 'margin-practice-script/1', language: 'en', title: 'Demo test',
  turns: [
    { id: 'q1', channel: 'interviewer', at: 200, durationMs: 400, text: 'Introduce yourself.' },
    { id: 'a1', channel: 'user', at: 800, durationMs: 400, text: 'I build services.' },
  ],
  answers: [], exam: { image: 'p.png' },
})) };
// PracticeSession.js is bundled with its own copy of ScriptedSttProvider; take the class it actually creates.
const ScriptedSttProvider = new PracticeSession(loaded, 'demo').createStt('user').constructor;
assert.equal(ScriptedSttProvider.name, 'ScriptedSttProvider');

// The production members that bind and start STT providers, lifted from main.ts.
const source = fs.readFileSync(new URL('../../main.ts', import.meta.url), 'utf8');
const tree = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true);
const appState = tree.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'AppState');
const lifted = ['createSTTProvider', 'startPracticeChannels', 'prewarmSttProviders', 'googleSTT', 'googleSTT_User'];
const members = appState.members.filter(node => lifted.includes(node.name?.getText(tree))).map(node => node.getText(tree));
assert.equal(members.length, 7, 'every lifted member (the two STT accessors are a getter and a setter each) is found in main.ts');
const compiled = ts.transpileModule(`class Subject { ${members.join('\n')} } exports.Subject = Subject;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

/** The user's saved speech provider: Soniox with a key. start() is where the real one connects. */
class SyntheticSoniox extends EventEmitter {
  static created = [];
  constructor(apiKey) { super(); this.apiKey = apiKey; this.starts = 0; this.stops = 0; SyntheticSoniox.created.push(this); }
  start() { this.starts++; }
  stop() { this.stops++; }
  write() {}
  finalize() {}
  setSampleRate() {}
  setAudioChannelCount() {}
  setRecognitionLanguage() {}
}

function demoFixture() {
  SyntheticSoniox.created = [];
  const credentialReads = [];
  const credentials = new Proxy({
    getSttProvider: () => 'soniox', getSttLanguage: () => 'en',
    getSonioxApiKey: () => { credentialReads.push('soniox-key'); return 'synthetic-only'; },
  }, { get: (target, key) => target[key] ?? (() => undefined) });
  const context = {
    exports: {}, console: { log() {}, warn() {}, error() {} }, SonioxStreamingSTT: SyntheticSoniox,
    SettingsManager: { getInstance: () => ({ getWrittenExamSettings: () => ({ enabled: false }) }) },
    require: () => ({ CredentialsManager: { getInstance: () => credentials } }),
  };
  vm.runInNewContext(compiled, context);
  let state;
  const f = mainFixture({
    sttProvider: channel => state.createSTTProvider(channel),
    inputDevices: async () => [{ id: 'mic-1', name: 'Synthetic microphone' }],
  });
  state = f.state;
  for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(context.exports.Subject.prototype))) {
    if (name !== 'constructor') Object.defineProperty(state, name, descriptor);
  }
  state.sendSttStatus = () => {};
  state.loadPractice = kind => new PracticeSession(loaded, kind);
  state.setPractice = next => { state.practice?.stop(); state.practice = next; };
  return { ...f, credentialReads };
}

const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
async function advance(t, ms, step = 50) {
  for (let spent = 0; spent < ms; spent += step) { t.mock.timers.tick(Math.min(step, ms - spent)); await settle(); }
}

test('a demo runs on the script even when the saved speech provider was prewarmed at launch, and a real meeting gets it back afterwards', async t => {
  const f = demoFixture();
  f.state.prewarmSttProviders(); // app ready
  const prewarmed = [f.session.get('interviewer'), f.session.get('user')];
  assert.ok(prewarmed.every(provider => provider instanceof SyntheticSoniox), 'the saved provider is bound at launch');
  assert.ok(prewarmed.every(provider => provider.starts === 0), 'prewarming does not connect');
  const readsAtLaunch = f.credentialReads.length;

  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  await f.state.startMeeting({ practice: 'demo' });
  assert.equal(f.state.practice.kind, 'demo');
  for (const channel of ['interviewer', 'user']) {
    assert.ok(f.session.get(channel) instanceof ScriptedSttProvider, `the ${channel} channel replays the script`);
  }
  assert.deepEqual(prewarmed.map(provider => provider.starts), [0, 0], 'the saved provider never connects during a demo');
  assert.equal(SyntheticSoniox.created.length, 2, 'no other real provider is created for the demo');
  assert.equal(f.credentialReads.length, readsAtLaunch, 'the demo reads no credentials');
  await advance(t, 1500);
  assert.deepEqual(f.transcripts.filter(row => row.final).map(row => [row.speaker, row.text]),
    [['interviewer', 'Introduce yourself.'], ['user', 'I build services.']], 'the scripted transcript appears');

  t.mock.timers.reset(); // the real close-out waits on real timers
  await f.state.endMeeting();
  assert.equal(f.state.practice, null);
  assert.equal(SyntheticSoniox.created.filter(provider => provider.starts > 0).length, 0, 'nothing real connected during the demo');

  // A real meeting after the demo uses the saved provider again, not the script.
  await f.start({ audio: { inputDeviceId: 'mic-1', outputDeviceId: 'sck' } });
  const bound = f.session.get('user');
  assert.ok(bound instanceof SyntheticSoniox, 'the real meeting binds the saved provider');
  assert.ok(!(f.session.get('interviewer') instanceof ScriptedSttProvider));
  assert.ok(bound.starts > 0, 'and starts it');
  await f.state.endMeeting();
});
