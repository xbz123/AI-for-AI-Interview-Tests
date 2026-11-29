// RehearsalPacer (practice rehearsal): when the interviewer's next line is spoken, when the
// script-finished and no-audio notices appear. Driven by events and a fake clock.
// Run after `node scripts/build-electron.js`:
//   node scripts/margin/isolation/run-node.mjs --test electron/audio/__tests__/RehearsalPacer.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { RehearsalPacer, PACING } = require('../../../dist-electron/electron/practice/RehearsalPacer.js');

const LINES = [
  { id: 'q1', text: 'Introduce yourself.', durationMs: 2000 },
  { id: 'q2', text: 'Design a link shortener.', durationMs: 2000 },
  { id: 'q3', text: 'Tell me about a conflict.', durationMs: 2000 },
];

function setup(lines = LINES) {
  let now = 0;
  const pending = new Set();
  const events = [];
  const timer = (fn, ms) => { const item = { at: now + ms, fn }; pending.add(item); return () => pending.delete(item); };
  const playbacks = [];
  const host = {
    speak: (line, playback) => { playbacks.push(playback); events.push(`speak ${line.id}@${now}`); },
    cancelSpeech: () => events.push(`cancel@${now}`),
    notice: notice => events.push(`${notice}@${now}`),
  };
  const pacer = new RehearsalPacer(lines, host, timer);
  const advance = ms => {
    const end = now + ms;
    for (;;) {
      const due = [...pending].filter(item => item.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      pending.delete(due); now = due.at; due.fn();
    }
    now = end;
  };
  // The overlay echoes the playback number of the speak event it reports on; by default, the latest one.
  const driver = {
    start: () => pacer.start(),
    lineEnded: (id, playback = playbacks.at(-1)) => pacer.lineEnded(id, playback),
    transcript: (channel, final) => pacer.transcript(channel, final),
    pause: () => pacer.pause(),
    resume: () => pacer.resume(),
    stop: () => pacer.stop(),
  };
  return { pacer: driver, events, advance, playbacks };
}
const spoken = events => events.filter(e => e.startsWith('speak'));
const hints = events => events.filter(e => e.startsWith('no-interviewer-audio'));

test('the first line plays shortly after start, and only once', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); pacer.start();
  advance(PACING.firstLineDelayMs - 1);
  assert.deepEqual(events, []);
  advance(1);
  assert.deepEqual(events, ['speak q1@2500']);
});

test('the next line waits for the candidate to speak, then for 4 seconds of quiet on the microphone', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.lineEnded('q1'); // at 2500
  advance(1000);
  pacer.transcript('user', false); // an interim text alone does not count as having spoken
  advance(PACING.quietMs + 500);
  assert.deepEqual(spoken(events), ['speak q1@2500'], 'no final yet: still waiting');
  pacer.transcript('user', true); // final at 8000
  advance(3000);
  pacer.transcript('user', false); // a new transcript restarts the quiet window
  advance(3999);
  assert.equal(spoken(events).length, 1);
  advance(1);
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q2@15000']);
});

test('transcripts that arrive while a line is being spoken do not count as the candidate answering', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.transcript('user', true); // echo of the speaker into the microphone, before the line ended
  pacer.lineEnded('q1');
  advance(PACING.quietMs * 3);
  assert.deepEqual(spoken(events), ['speak q1@2500']);
});

test('a candidate who never speaks gets the next line 120 seconds after the previous one ended', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.lineEnded('q1');
  advance(PACING.fallbackMs - 1);
  assert.equal(spoken(events).length, 1);
  advance(1);
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q2@122500']);
});

test('a line end that does not match the line being spoken is ignored', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.lineEnded('q2');
  pacer.transcript('user', true);
  advance(PACING.quietMs * 2);
  assert.deepEqual(spoken(events), ['speak q1@2500']);
});

test('a synthesizer that never reports the end does not stall the rehearsal', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  advance(LINES[0].durationMs * 2 + 15_000); // treated as ended; then the 120 s fallback runs
  advance(PACING.fallbackMs);
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q2@' + (2500 + 19_000 + PACING.fallbackMs)]);
});

test('after the last line a one-time notice says the script is finished, and nothing more is spoken', () => {
  const { pacer, events, advance } = setup([LINES[0]]);
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.lineEnded('q1');
  assert.deepEqual(events, ['speak q1@2500', 'script-finished@2500']);
  pacer.transcript('user', true);
  advance(PACING.fallbackMs * 2);
  pacer.lineEnded('q1');
  assert.equal(events.filter(e => e.startsWith('script-finished')).length, 1);
  assert.equal(spoken(events).length, 1);
});

test('with no interviewer transcript 15 seconds after the first line ended, the no-audio hint shows once', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.lineEnded('q1');
  advance(PACING.noAudioHintMs - 1);
  assert.equal(hints(events).length, 0);
  advance(1);
  assert.deepEqual(hints(events), ['no-interviewer-audio@' + (2500 + PACING.noAudioHintMs)]);
  // Later lines and their ends do not repeat it.
  pacer.transcript('user', true); advance(PACING.quietMs);
  pacer.lineEnded('q2'); advance(PACING.noAudioHintMs * 3);
  assert.equal(hints(events).length, 1);
});

test('the no-audio hint does not show when the interviewer channel produced any transcript', () => {
  const early = setup();
  early.pacer.start(); early.advance(PACING.firstLineDelayMs);
  early.pacer.transcript('interviewer', false); // heard while the line was still being spoken
  early.pacer.lineEnded('q1');
  early.advance(PACING.noAudioHintMs * 2);
  assert.equal(hints(early.events).length, 0);

  const late = setup();
  late.pacer.start(); late.advance(PACING.firstLineDelayMs);
  late.pacer.lineEnded('q1');
  late.advance(PACING.noAudioHintMs - 1000);
  late.pacer.transcript('interviewer', true);
  late.advance(PACING.noAudioHintMs);
  assert.equal(hints(late.events).length, 0);
});

test('the hint is still shown when the script has a single line that has already finished', () => {
  const { pacer, events, advance } = setup([LINES[0]]);
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.lineEnded('q1');
  advance(PACING.noAudioHintMs);
  assert.equal(hints(events).length, 1);
});

test('pause stops the clocks and resume restarts them; stop cancels speech and silences everything', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.lineEnded('q1');
  pacer.pause();
  advance(PACING.fallbackMs * 2);
  assert.deepEqual(events, ['speak q1@2500'], 'nothing happens while paused (written exam)');
  const resumedAt = 2500 + PACING.fallbackMs * 2;
  pacer.resume();
  advance(PACING.noAudioHintMs);
  assert.deepEqual(hints(events), ['no-interviewer-audio@' + (resumedAt + PACING.noAudioHintMs)]);
  advance(PACING.fallbackMs - PACING.noAudioHintMs);
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q2@' + (resumedAt + PACING.fallbackMs)]);
  pacer.stop();
  const count = events.length;
  assert.equal(events.at(-1), 'cancel@' + (resumedAt + PACING.fallbackMs));
  pacer.lineEnded('q2'); pacer.transcript('user', true);
  advance(PACING.fallbackMs * 2);
  assert.equal(events.length, count, 'nothing after stop');
});

test('a microphone final right after a line ends is treated as the interviewer heard through speakers', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.lineEnded('q1'); // at 2500
  advance(PACING.echoGraceMs - 1);
  pacer.transcript('user', true); // the interviewer's own words, picked up by the microphone
  advance(PACING.quietMs + 1000);
  assert.deepEqual(spoken(events), ['speak q1@2500'], 'an echo does not count as the candidate answering');
  pacer.transcript('user', true); // the candidate, after the grace window
  advance(PACING.quietMs);
  assert.equal(spoken(events).length, 2);
});

test('a candidate still answering 120 seconds after the line ended is not interrupted', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.lineEnded('q1'); // at 2500
  advance(PACING.echoGraceMs + 1000);
  pacer.transcript('user', true); // the candidate starts answering
  // They keep talking, a transcript every 2 s, well past the 120 s fallback.
  let t = PACING.echoGraceMs + 1000;
  while (t < PACING.fallbackMs + 30_000) {
    advance(2000); t += 2000;
    pacer.transcript('user', t % 4000 === 0);
  }
  assert.deepEqual(spoken(events), ['speak q1@2500'], 'the fallback does not cut a speaking candidate off');
  const quietFrom = 2500 + t;
  advance(PACING.quietMs - 1);
  assert.equal(spoken(events).length, 1);
  advance(1);
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q2@' + (quietFrom + PACING.quietMs)]);
});

test('a written-exam pause after the candidate spoke does not bring the fallback back on resume', () => {
  const { pacer, events, advance } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.transcript('interviewer', true);
  pacer.lineEnded('q1'); // at 2500
  advance(PACING.echoGraceMs + 1000);
  pacer.transcript('user', true); // the candidate has answered
  pacer.pause();
  advance(10_000);
  pacer.resume();
  // They keep talking after the resume for longer than the fallback.
  for (let i = 0; i < 70; i++) { advance(2000); pacer.transcript('user', false); }
  assert.deepEqual(spoken(events), ['speak q1@2500']);
  const quietFrom = 2500 + PACING.echoGraceMs + 1000 + 10_000 + 140_000;
  advance(PACING.quietMs);
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q2@' + (quietFrom + PACING.quietMs)]);
});

test('switching to the written exam mid-line stops the interviewer, and switching back replays that line from its start', () => {
  const { pacer, events, advance, playbacks } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs); // q1 at 2500
  advance(1000);
  pacer.pause(); // at 3500, half-way through q1
  assert.deepEqual(events, ['speak q1@2500', 'cancel@3500'], 'the interviewer is silenced at once');
  advance(PACING.fallbackMs * 2);
  assert.deepEqual(events, ['speak q1@2500', 'cancel@3500'], 'nothing while paused, not even the speech time-out');
  const resumedAt = 3500 + PACING.fallbackMs * 2;
  pacer.resume();
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q1@' + resumedAt], 'the interrupted line is spoken again');
  assert.notEqual(playbacks[1], playbacks[0], 'the replay is a new playback');
  // Then pacing continues as normal from the replay's end.
  advance(1000);
  pacer.lineEnded('q1');
  advance(PACING.echoGraceMs);
  pacer.transcript('user', true);
  advance(PACING.quietMs);
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q1@' + resumedAt, 'speak q2@' + (resumedAt + 1000 + PACING.echoGraceMs + PACING.quietMs)]);
});

test('the end report of the cancelled playback, arriving while paused, does not count the line as heard', () => {
  const { pacer, events, advance, playbacks } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs);
  pacer.pause();
  const cancelled = playbacks[0];
  pacer.lineEnded('q1', cancelled); // the cancelled utterance's onend, reported late over IPC
  advance(10_000);
  pacer.resume();
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q1@12500'], 'still replayed');
  // The replay is still being spoken: an answer now does not bring the next line.
  advance(PACING.echoGraceMs + 1000);
  pacer.transcript('user', true);
  advance(PACING.quietMs);
  assert.equal(spoken(events).length, 2);
  pacer.lineEnded('q1'); // the replay's own end
  advance(PACING.echoGraceMs);
  pacer.transcript('user', true);
  advance(PACING.quietMs);
  assert.equal(spoken(events).at(-1).split('@')[0], 'speak q2');
});

test('the end report of the cancelled playback, arriving after a quick switch back, does not end the replay', () => {
  const { pacer, events, advance, playbacks } = setup();
  pacer.start(); advance(PACING.firstLineDelayMs); // q1 at 2500
  pacer.pause();
  advance(10);
  pacer.resume(); // replay at 2510
  pacer.lineEnded('q1', playbacks[0]); // the late report of the cancelled playback
  advance(1000);
  pacer.lineEnded('q1', playbacks[1]); // the replay's own end, at 3510
  // Had the stale report ended the replay, the 120 s fallback would have brought q2 at 122510.
  advance(PACING.fallbackMs - 1);
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q1@2510']);
  advance(1);
  assert.deepEqual(spoken(events), ['speak q1@2500', 'speak q1@2510', 'speak q2@' + (3510 + PACING.fallbackMs)]);
});

test('a pause with no line being spoken cancels nothing and replays nothing', () => {
  const listening = setup();
  listening.pacer.start(); listening.advance(PACING.firstLineDelayMs);
  listening.pacer.lineEnded('q1'); // at 2500
  listening.pacer.pause();
  listening.advance(1000);
  listening.pacer.resume(); // at 3500: the fallback restarts from here
  assert.deepEqual(listening.events, ['speak q1@2500']);
  listening.advance(PACING.fallbackMs);
  assert.deepEqual(spoken(listening.events), ['speak q1@2500', 'speak q2@' + (3500 + PACING.fallbackMs)]);

  const beforeFirst = setup();
  beforeFirst.pacer.start(); beforeFirst.advance(1000);
  beforeFirst.pacer.pause();
  beforeFirst.advance(10_000);
  beforeFirst.pacer.resume(); // at 11000: the first-line delay restarts
  beforeFirst.advance(PACING.firstLineDelayMs);
  assert.deepEqual(beforeFirst.events, ['speak q1@' + (11_000 + PACING.firstLineDelayMs)]);
});
