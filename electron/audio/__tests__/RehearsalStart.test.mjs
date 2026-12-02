// Main-process wiring of a rehearsal (practice, 彩排) on the production AppState methods: it runs the
// real start checks and the real capture and speech path, only the interviewer is simulated (its
// lines are handed to the host to speak, paced by transcripts), and ending the meeting silences it.
// The Electron e2e cannot run a rehearsal end to end (it would need real audio capture and a speech
// service), so this covers the wiring. Run after `node scripts/build-electron.js`:
//   node scripts/margin/isolation/run-node.mjs --test electron/audio/__tests__/RehearsalStart.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mainFixture } from './mainMeetingFixture.mjs';

const require = createRequire(import.meta.url);
const { parseScenario } = require('../../../dist-electron/electron/practice/scenario.js');
const { PracticeSession } = require('../../../dist-electron/electron/practice/PracticeSession.js');
const { PACING } = require('../../../dist-electron/electron/practice/RehearsalPacer.js');

const loaded = { imagePath: 'unused.png', scenario: parseScenario(JSON.stringify({
  format: 'margin-practice-script/1', language: 'en', title: 'Rehearsal test',
  turns: [
    { id: 'q1', channel: 'interviewer', at: 0, durationMs: 1000, text: 'Introduce yourself.' },
    { id: 'q2', channel: 'interviewer', at: 5000, durationMs: 1000, text: 'Design a cache.' },
  ],
  answers: [], exam: { image: 'p.png' },
})) };

function rehearsalFixture(options = {}) {
  const calls = [];
  const f = mainFixture(options);
  const playbacks = [];
  const host = { speak: (line, playback) => { playbacks.push(playback); calls.push('speak ' + line.id); }, cancelSpeech: () => calls.push('cancel'), notice: n => calls.push(n) };
  f.state.loadPractice = kind => new PracticeSession(loaded, kind, kind === 'rehearsal' ? host : undefined);
  f.state.setPractice = next => { f.state.practice?.stop(); f.state.practice = next; };
  return { ...f, calls, playbacks };
}

test('a rehearsal without a speech service is refused with the real meeting reason, and nothing is set up', async () => {
  const reason = 'STT is not configured. Select a speech provider and save its credentials before starting a meeting.';
  const f = rehearsalFixture({ requireSttConfigured() { throw new Error(reason); } });
  await assert.rejects(f.state.startMeeting({ practice: 'rehearsal' }), { message: reason });
  assert.equal(f.state.practice ?? null, null);
  assert.equal(f.state.isMeetingActive, false);
  assert.equal(f.audio.microphones.length, 0);
});

test('a rehearsal is refused when the microphone permission is denied, like a real meeting', async () => {
  const f = rehearsalFixture({ microphonePermission: async () => false });
  await assert.rejects(f.state.startMeeting({ practice: 'rehearsal' }), /permission denied/);
  assert.equal(f.state.practice ?? null, null);
});

test('a rehearsal runs the real checks and captures, and paces the interviewer from the transcripts', async t => {
  let checks = 0, permissions = 0;
  const f = rehearsalFixture({ requireSttConfigured() { checks++; }, microphonePermission: async () => { permissions++; return true; },
    inputDevices: async () => [{ id: 'mic-1', name: 'Synthetic microphone' }] });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await f.start({ practice: 'rehearsal', audio: { inputDeviceId: 'mic-1', outputDeviceId: 'sck' } });
  assert.deepEqual([checks, permissions], [1, 1], 'the real start checks ran');
  assert.equal(f.state.practice.kind, 'rehearsal');
  assert.equal(f.state.practice.scripted, false);
  assert.equal(f.state.practice.answers, null, 'no scripted answers');
  assert.equal(f.state.practice.imagePath, null, 'the real screen is captured');
  assert.equal(f.state.writtenMeeting, false);
  assert.equal(f.audio.microphones[0].id, 'mic-1', 'the real microphone capture started');
  assert.equal(f.audio.systems[0].id, 'sck', 'the real system-audio capture started');
  assert.ok(f.providers.every(provider => provider.constructor.name !== 'ScriptedSttProvider'), 'the saved speech provider, not the script');

  assert.deepEqual(f.calls, []);
  t.mock.timers.tick(PACING.firstLineDelayMs);
  assert.deepEqual(f.calls, ['speak q1']);
  f.state.practice.pacer.lineEnded('q1', f.playbacks.at(-1));
  // After the echo grace window, a final transcript from the microphone, then 4 seconds of quiet, brings the second line.
  const session = f.state.activeAudioSession;
  t.mock.timers.tick(PACING.echoGraceMs);
  f.state.handleSttTranscript({ sessionId: session, channel: 'user', text: 'I build services.', final: true, timestamp: 1, segmentId: 's1' });
  t.mock.timers.tick(PACING.quietMs);
  assert.deepEqual(f.calls, ['speak q1', 'speak q2']);
  // An interviewer transcript (what the system-audio capture hears) means the sound arrived: no hint.
  f.state.handleSttTranscript({ sessionId: session, channel: 'interviewer', text: 'Design a cache.', final: true, timestamp: 2, segmentId: 's2' });
  f.state.practice.pacer.lineEnded('q2', f.playbacks.at(-1));
  assert.deepEqual(f.calls, ['speak q1', 'speak q2', 'script-finished']);
  t.mock.timers.tick(PACING.noAudioHintMs * 2);
  assert.equal(f.calls.includes('no-interviewer-audio'), false);

  t.mock.timers.reset(); // the real close-out waits on real timers
  await f.state.endMeeting();
  assert.equal(f.calls.at(-1), 'cancel', 'ending the meeting silences the interviewer');
  assert.equal(f.state.practice, null);
});
