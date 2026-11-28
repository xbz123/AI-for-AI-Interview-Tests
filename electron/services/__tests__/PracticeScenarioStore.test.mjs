// Practice scripts (product.md 练习模式, 开发用剧本): the built-in scripts load and meet the content
// brief, ScenarioStore validates a script's format at load and refuses malformed ones with a message
// naming the problem, and the timeline expansion that ScriptedSttProvider replays is ordered.
// Run after `node scripts/build-electron.js`:
//   node scripts/margin/isolation/run-node.mjs --test electron/services/__tests__/PracticeScenarioStore.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { REPO } from '../../../scripts/margin/isolation/env.mjs';

const require = createRequire(import.meta.url);
const { ScenarioStore, ScenarioError, parseScenario, expandTurn, currentInterviewerTurn, ANSWER_ACTIONS } = require('../../../dist-electron/electron/practice/scenario.js');
const ASSETS = path.join(REPO, 'assets');

const good = () => ({
  format: 'margin-practice-script/1', language: 'en', title: 'T',
  turns: [
    { id: 'q1', channel: 'interviewer', at: 1000, durationMs: 2000, text: 'Tell me about yourself please.' },
    { id: 'a1', channel: 'user', at: 4000, text: 'I build backend services.' },
  ],
  answers: [{ action: 'what-to-say', after: 'q1', text: 'An answer.' }],
  exam: { image: 'problem.png' },
});
const refused = (mutate, pattern) => {
  const script = good(); mutate(script);
  assert.throws(() => parseScenario(JSON.stringify(script), 'bad.json'), error => error instanceof ScenarioError && pattern.test(error.message) && error.message.startsWith('bad.json: '));
};

test('both built-in scripts load, match their language and cover the content brief', () => {
  const store = new ScenarioStore({ assetsDir: ASSETS });
  for (const language of ['en', 'zh-CN']) {
    const { scenario, imagePath } = store.get(language);
    assert.equal(scenario.language, language);
    assert.ok(fs.statSync(imagePath).size > 10_000, 'the built-in problem picture exists');
    assert.ok(path.basename(imagePath).includes(language));
    const interviewer = scenario.turns.filter(turn => turn.channel === 'interviewer').map(turn => turn.id);
    for (const id of ['greet', 'design-q', 'design-follow', 'behav-q']) assert.ok(interviewer.includes(id), `${language} has the ${id} question`);
    assert.ok(scenario.turns.some(turn => turn.channel === 'user'), 'the microphone channel replays the candidate');
    const end = Math.max(...scenario.turns.map(turn => turn.at + turn.durationMs));
    assert.ok(end >= 240_000 && end <= 330_000, `about five minutes, got ${end} ms`);
    for (const action of ANSWER_ACTIONS) assert.ok(scenario.answers.some(answer => answer.action === action), `${language} covers ${action}`);
    assert.equal(scenario.answers.filter(answer => answer.failure).length, 1, 'one preset failure');
    // Every question has a pre-written What to answer.
    for (const id of interviewer) assert.ok(scenario.answers.some(answer => answer.action === 'what-to-say' && answer.after === id), `${language} answers ${id}`);
  }
  // The store is read-only and caches: the same frozen object comes back.
  assert.equal(store.get('en'), store.get('en'));
  assert.ok(Object.isFrozen(store.get('en').scenario));
});

test('a malformed script is refused at load with a message naming the problem', () => {
  assert.throws(() => parseScenario('{not json', 'bad.json'), /bad\.json: not valid JSON/);
  assert.throws(() => parseScenario('[]', 'bad.json'), /must be a JSON object/);
  assert.throws(() => parseScenario('x'.repeat(1_048_577), 'bad.json'), /larger than 1 MB/);
  refused(script => { script.format = 'other'; }, /format must be/);
  refused(script => { script.language = 'fr'; }, /language must be/);
  refused(script => { script.surprise = 1; }, /unknown field "surprise"/);
  refused(script => { script.title = ''; }, /title must be a non-empty string/);
  refused(script => { script.turns = []; }, /turns must hold/);
  refused(script => { script.turns[0].id = 'Not Valid'; }, /turns\[0\]\.id/);
  refused(script => { script.turns[1].id = 'q1'; }, /used twice/);
  refused(script => { script.turns[0].channel = 'robot'; }, /channel must be/);
  refused(script => { script.turns[0].at = -1; }, /turns\[0\]\.at must be a whole number/);
  refused(script => { script.turns[0].text = '   '; }, /turns\[0\]\.text must be a non-empty string/);
  refused(script => { script.turns[0].partials = [1]; }, /partials\[0\]/);
  refused(script => { script.turns[0].extra = true; }, /turns\[0\] has an unknown field "extra"/);
  refused(script => { script.turns.push({ id: 'q2', channel: 'interviewer', at: 1500, durationMs: 500, text: 'Overlapping.' }); }, /starts before the previous interviewer turn has ended/);
  refused(script => { script.turns.splice(0, 1); script.answers = []; }, /at least one interviewer turn/);
  refused(script => { script.answers[0].action = 'dance'; }, /answers\[0\]\.action must be one of/);
  refused(script => { script.answers[0].after = 'a1'; }, /after must name an interviewer turn/);
  refused(script => { script.answers[0].after = 'missing'; }, /after must name an interviewer turn/);
  refused(script => { script.answers.push({ ...script.answers[0] }); }, /repeats action "what-to-say" after "q1"/);
  refused(script => { script.answers[0].text = ''; }, /answers\[0\]\.text/);
  refused(script => { script.answers[0].intervalMs = 0; }, /intervalMs must be a whole number/);
  refused(script => { script.answers[0].failure = 'boom'; }, /failure must be "first-token-timeout"/);
  refused(script => { script.answers[0] = { action: 'screenshot', text: 'x', failure: 'first-token-timeout' }; }, /screenshot answer cannot fail/);
  refused(script => { script.exam = {}; }, /exam\.image must be a png or jpg file name/);
  refused(script => { script.exam.image = '../secret.png'; }, /exam\.image must be a png or jpg file name/);
  refused(script => { delete script.exam; }, /exam must be an object/);
});

test('an external script is read from the file given and its picture must sit next to it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-practice-script-'));
  try {
    const file = path.join(dir, 'dev.json');
    fs.writeFileSync(file, JSON.stringify(good()));
    const store = new ScenarioStore({ assetsDir: ASSETS, devScript: file });
    assert.throws(() => store.get('en'), /the exam image "problem\.png" is missing/);
    fs.writeFileSync(path.join(dir, 'problem.png'), 'png');
    const loaded = new ScenarioStore({ assetsDir: ASSETS, devScript: file }).get('zh-CN');
    assert.equal(loaded.scenario.title, 'T', 'the external file replaces the built-in script whatever the UI language');
    assert.equal(loaded.imagePath, path.join(dir, 'problem.png'));
    assert.throws(() => new ScenarioStore({ assetsDir: ASSETS, devScript: path.join(dir, 'missing.json') }).get('en'), /missing\.json: the practice script cannot be read/);
    fs.writeFileSync(file, '{"format":"x"}');
    assert.throws(() => new ScenarioStore({ assetsDir: ASSETS, devScript: file }).get('en'), /dev\.json: format must be/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a line replays as interim texts, in order, ending with its final at the end of the speech', () => {
  const { scenario } = new ScenarioStore({ assetsDir: ASSETS }).get('en');
  for (const turn of scenario.turns) {
    const events = expandTurn(turn);
    assert.equal(events.at(-1).final, true);
    assert.equal(events.at(-1).text, turn.text);
    assert.equal(events.at(-1).at, turn.at + turn.durationMs);
    assert.equal(events.slice(0, -1).some(event => event.final), false, 'only the last event is final');
    assert.deepEqual(events.map(event => event.at), [...events.map(event => event.at)].sort((a, b) => a - b), 'in time order');
    assert.ok(events[0].at >= turn.at);
  }
  // Without partials the line grows by prefixes.
  const grown = expandTurn({ id: 'x', channel: 'user', at: 0, durationMs: 4000, text: 'one two three four five six' });
  const interim = grown.slice(0, -1).map(event => event.text);
  assert.ok(interim.length >= 2);
  for (let i = 1; i < interim.length; i++) assert.ok(interim[i].startsWith(interim[i - 1]) && interim[i].length >= interim[i - 1].length);
  // Explicit partials are replayed as given, so a later one may revise an earlier one.
  const revised = scenario.turns.find(turn => turn.partials);
  assert.ok(revised, 'the built-in script shows a revision');
  const texts = expandTurn(revised).map(event => event.text);
  assert.equal(texts.length, revised.partials.length + 1);
  assert.deepEqual(texts.slice(0, -1), revised.partials);
});

test('the interviewer question an action answers is the latest one started at that script time', () => {
  const { scenario } = new ScenarioStore({ assetsDir: ASSETS }).get('en');
  assert.equal(currentInterviewerTurn(scenario, 0), undefined);
  assert.equal(currentInterviewerTurn(scenario, 2000).id, 'greet');
  assert.equal(currentInterviewerTurn(scenario, 60_000).id, 'design-q');
  assert.equal(currentInterviewerTurn(scenario, 130_000).id, 'design-follow');
  assert.equal(currentInterviewerTurn(scenario, 10 * 60_000).id, 'wrap');
});
