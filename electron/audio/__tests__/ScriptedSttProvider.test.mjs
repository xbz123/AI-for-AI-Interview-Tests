// ScriptedSttProvider (practice demo): the script's lines reach MeetingSttSession as interim texts,
// revisions and finals in order, audio is ignored, seal()/finalize()/stop() behave as the
// ManagedSttProvider contract needs, and the real MeetingSttSession close-out, freeze and dictation
// scope run on top of it unchanged.
// Run after `node scripts/build-electron.js`:
//   node scripts/margin/isolation/run-node.mjs --test electron/audio/__tests__/ScriptedSttProvider.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseScenario } = require('../../../dist-electron/electron/practice/scenario.js');
const { ScriptedSttProvider, PracticeClock } = require('../../../dist-electron/electron/practice/ScriptedSttProvider.js');
const { MeetingSttSession } = require('../../../dist-electron/electron/audio/MeetingSttSession.js');

const scenario = parseScenario(JSON.stringify({
  format: 'margin-practice-script/1', language: 'en', title: 'T',
  turns: [
    { id: 'q1', channel: 'interviewer', at: 1000, durationMs: 3000, text: 'Tell me about yourself.',
      partials: ['Tell me', 'Tell me a bout your', 'Tell me about yourself'] },
    { id: 'a1', channel: 'user', at: 1000, durationMs: 4000, text: 'I would shard the table by user id.' },
    { id: 'a2', channel: 'user', at: 8000, durationMs: 2000, text: 'Then add a cache.' },
  ],
  answers: [], exam: { image: 'p.png' },
}));

const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
// Moves the mock clock in small steps so every timer due in between fires in order.
async function advance(t, ms, step = 50) {
  for (let spent = 0; spent < ms; spent += step) { t.mock.timers.tick(Math.min(step, ms - spent)); await settle(); }
}
const enabled = new WeakSet();
function playing(t, channel) {
  if (!enabled.has(t)) { enabled.add(t); t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 }); }
  const clock = new PracticeClock();
  const provider = new ScriptedSttProvider(channel, scenario, clock);
  const events = [];
  provider.on('transcript', event => events.push({ ...event, at: clock.now() }));
  return { clock, provider, events };
}

test('a line arrives as interim texts, a revision and a final, in script order and time', async t => {
  const { clock, provider, events } = playing(t, 'interviewer');
  clock.resume(); provider.start();
  await advance(t, 6000);
  assert.deepEqual(events.map(event => [event.text, event.isFinal]), [
    ['Tell me', false], ['Tell me a bout your', false], ['Tell me about yourself', false], ['Tell me about yourself.', true],
  ]);
  assert.ok(events.every(event => event.segmentId === 'q1'), 'one segment id per line');
  assert.deepEqual(events.map(event => event.at), [1000, 1750, 2500, 4000], 'spread over the line, the final at its end');
  assert.ok(!events[2].text.startsWith(events[1].text), 'the third text revises the second');
  provider.stop();
});

test('only its own channel is replayed and audio written to it is ignored', async t => {
  const { clock, provider, events } = playing(t, 'user');
  clock.resume(); provider.start();
  provider.write(Buffer.alloc(3200, 1)); provider.setSampleRate(48000); provider.setAudioChannelCount(2); provider.notifySpeechEnded();
  await advance(t, 11_000);
  assert.deepEqual([...new Set(events.map(event => event.segmentId))], ['a1', 'a2']);
  assert.equal(events.filter(event => event.isFinal).map(event => event.text).join('|'), 'I would shard the table by user id.|Then add a cache.');
  provider.stop();
});

test('seal() has nothing pending between lines and completes at the final of a line being spoken', async t => {
  const { clock, provider } = playing(t, 'user');
  clock.resume(); provider.start();
  await advance(t, 500);
  const idle = provider.seal(500, 'user');
  assert.deepEqual({ scopes: idle.scopes, pending: idle.pending }, { scopes: [], pending: false });
  assert.equal(await idle.done, 'no-pending');
  await advance(t, 2500); // mid line a1
  const during = provider.seal(3000, 'user');
  assert.equal(during.pending, true);
  let outcome;
  during.done.then(value => { outcome = value; });
  await advance(t, 1500);
  assert.equal(outcome, undefined, 'still being spoken');
  await advance(t, 1500); // a1's final at 5000
  assert.equal(outcome, 'complete');
  provider.stop();
});

test('stop() ends a pending seal as unknown and silences the provider; finalize() flushes the open line', async t => {
  const stopped = playing(t, 'user');
  stopped.clock.resume(); stopped.provider.start();
  await advance(t, 2000);
  const seal = stopped.provider.seal(2000, 'user');
  stopped.provider.stop();
  assert.equal(await seal.done, 'unknown');
  const count = stopped.events.length;
  await advance(t, 6000);
  assert.equal(stopped.events.length, count, 'nothing is emitted after stop');

  const flushed = playing(t, 'interviewer');
  flushed.clock.resume(); flushed.provider.start();
  await advance(t, 2000); // two interims shown
  flushed.provider.finalize();
  const last = flushed.events.at(-1);
  assert.deepEqual([last.text, last.isFinal, last.segmentId], ['Tell me a bout your', true, 'q1'], 'the text so far becomes the final');
  flushed.provider.finalize();
  assert.equal(flushed.events.filter(event => event.isFinal).length, 1, 'a second flush adds nothing');
  flushed.provider.stop();
});

test('a provider started in the middle of a line shows what had been said, then carries on', async t => {
  const { clock, provider, events } = playing(t, 'interviewer');
  clock.resume();
  t.mock.timers.tick(2000);
  provider.start();
  assert.deepEqual(events.map(event => [event.text, event.isFinal]), [['Tell me a bout your', false]]);
  await advance(t, 2500);
  assert.deepEqual(events.map(event => event.isFinal), [false, false, true]);
  provider.stop();
});

test('the real MeetingSttSession runs close-out, freeze and dictation on the scripted channels', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const clock = new PracticeClock();
  const seen = [];
  const session = new MeetingSttSession({ create: channel => new ScriptedSttProvider(channel, scenario, clock), onTranscript: event => seen.push(event) });
  session.begin('practice-1');
  const interviewer = session.ensure('interviewer'), user = session.ensure('user');
  clock.resume(); interviewer.start(); user.start();
  const mark = session.markDictation(Date.now()); // Answer pressed before the candidate speaks
  await advance(t, 3000);
  // Stop pressed while the candidate is mid-line: the seal completes at the line's final.
  const collector = session.collect({ cutoffAt: Date.now(), deadline: Date.now() + 10_000, signal: new AbortController().signal, dictation: mark });
  let frozen;
  collector.frozen.then(value => { frozen = value; });
  await advance(t, 3000);
  assert.ok(frozen, 'frozen once the sealed line completed, not at the 3 s tail limit');
  assert.equal(frozen.dictation, 'I would shard the table by user id.');
  assert.equal(frozen.interviewerHeard, true);
  assert.equal(frozen.channels.interviewer.segments.at(-1).text, 'Tell me about yourself.');

  const key = seen.find(event => event.channel === 'interviewer').segmentId;
  const revisions = seen.filter(event => event.segmentId === key).map(event => event.revision);
  assert.deepEqual(revisions, [...revisions].sort((a, b) => a - b), 'revisions rise');
  assert.equal(session.record(key).final, true);

  await advance(t, 3000);
  const drained = session.drain(5000, 0);
  await advance(t, 100);
  const result = await drained;
  assert.deepEqual({ timedOut: result.timedOut, failed: result.failedChannels }, { timedOut: false, failed: [] });
  assert.equal(seen.filter(event => event.channel === 'user' && event.final).length >= 1, true);
});
