// ScriptedAnswerSource (practice demo): pre-written answers stream as deltas, the answer follows the
// interviewer question current at script time and stays with a retried question, uncovered input gets
// the fixed notice, a screenshot question gets the written answer, cancel stops the stream, and the
// preset failure is ended by the real first-token limit of a real GenerationTask so the retry runs
// through real logic. Nothing here may touch the network.
// Run after `node scripts/build-electron.js`:
//   node scripts/margin/isolation/run-node.mjs --test electron/llm/__tests__/ScriptedAnswerSource.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseScenario } = require('../../../dist-electron/electron/practice/scenario.js');
const { ScriptedAnswerSource, UNCOVERED_TEXT, isScriptedAnswerSource } = require('../../../dist-electron/electron/practice/ScriptedAnswerSource.js');
const { GenerationTask, generateTask } = require('../../../dist-electron/electron/llm/generateTask.js');
const { generateOnce } = require('../../../dist-electron/electron/llm/generateOnce.js');

const make = language => parseScenario(JSON.stringify({
  format: 'margin-practice-script/1', language, title: 'T',
  turns: [
    { id: 'q1', channel: 'interviewer', at: 1000, durationMs: 2000, text: 'First question please.' },
    { id: 'q2', channel: 'interviewer', at: 5000, durationMs: 2000, text: 'Second question please.' },
  ],
  answers: [
    { action: 'what-to-say', text: 'Nothing yet.', firstTokenMs: 0, intervalMs: 1 },
    { action: 'what-to-say', after: 'q1', text: 'Answer one.', firstTokenMs: 0, intervalMs: 1, chunkChars: 4 },
    { action: 'what-to-say', after: 'q2', text: 'Answer two.', firstTokenMs: 0, intervalMs: 1, failure: 'first-token-timeout' },
    { action: 'screenshot', text: 'Code answer.', firstTokenMs: 0, intervalMs: 1 },
  ],
  exam: { image: 'p.png' },
}));
const request = (signal, contents = [{ text: 'prompt' }]) => ({ protocol: 'chat-completions', purpose: 'answer', model: 'practice-demo', contents, maxOutputTokens: 100, dataScopes: [], stream: true, signal });
const collect = async source => { const events = []; for await (const event of source) events.push(event); return events; };
const text = events => events.filter(event => event.type === 'delta').map(event => event.text).join('');

let position = 0;
const source = new ScriptedAnswerSource(make('en'), () => position);
const noNetwork = () => { throw new Error('the demo must not use the network'); };
const realFetch = globalThis.fetch;
globalThis.fetch = noNetwork;
test.after(() => { globalThis.fetch = realFetch; });

test('a covered action streams its pre-written answer in chunks and completes', async () => {
  position = 2000;
  const events = await collect(source.generate(request(), { questionId: 'covered', entryPoint: 'what-to-say' }));
  assert.deepEqual(events.filter(event => event.type === 'delta').map(event => event.text), ['Answ', 'er o', 'ne.']);
  assert.deepEqual(events.at(-1), { type: 'finish', status: 'completed', finishReason: 'stop' });
  assert.equal(isScriptedAnswerSource(source), true);
  assert.equal(isScriptedAnswerSource({ generate() {} }), false);
});

test('the answer follows the interviewer question current at script time and stays with a retried question', async () => {
  position = 0;
  assert.equal(text(await collect(source.generate(request(), { questionId: 'early', entryPoint: 'what-to-say' }))), 'Nothing yet.');
  position = 2000;
  assert.equal(text(await collect(source.generate(request(), { questionId: 'second', entryPoint: 'what-to-say' }))), 'Answer one.');
  position = 9000; // the retry happens much later, after the next question started
  assert.equal(text(await collect(source.generate(request(), { questionId: 'second', entryPoint: 'what-to-say' }))), 'Answer one.', 'same question, same answer');
});

test('uncovered input shows the fixed notice in the script language; a screenshot question gets the written answer', async () => {
  position = 2000;
  assert.equal(text(await collect(source.generate(request(), { questionId: 'typed', entryPoint: 'text' }))), UNCOVERED_TEXT.en);
  assert.equal(text(await collect(source.generate(request(), { questionId: 'clarify', entryPoint: 'clarify' }))), UNCOVERED_TEXT.en, 'an action the script lacks is uncovered too');
  const zh = new ScriptedAnswerSource(make('zh-CN'), () => position);
  assert.equal(text(await collect(zh.generate(request(), { questionId: 'typed', entryPoint: 'text' }))), '演示只有预写回答，彩排可以体验真实回答');
  const image = [{ text: 'solve' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }];
  assert.equal(text(await collect(source.generate(request(undefined, image), { questionId: 'shot', entryPoint: 'text' }))), 'Code answer.');
});

test('cancel stops the stream at once and reports cancelled', async () => {
  position = 2000;
  const controller = new AbortController();
  const events = [];
  for await (const event of source.generate(request(controller.signal), { questionId: 'cancel', entryPoint: 'what-to-say' })) {
    events.push(event);
    if (event.type === 'delta') controller.abort();
  }
  assert.deepEqual(events.map(event => event.type === 'delta' ? event.text : event.status), ['Answ', 'cancelled']);
  const before = new AbortController(); before.abort();
  assert.deepEqual(await collect(source.generate(request(before.signal), { questionId: 'before', entryPoint: 'what-to-say' })), [{ type: 'finish', status: 'cancelled' }]);
});

test('the preset failure stalls until the real first-token limit ends it; the retry then gets the answer', async () => {
  position = 6000; // q2 is current: its answer fails once
  const policy = { interviewFirstTokenSeconds: 0.05, interviewTotalSeconds: 5, writtenTotalSeconds: 5 };
  const run = async () => {
    const task = new GenerationTask('scripted', undefined, policy, 'interview');
    task.questionId = 'failing-question';
    task.entryPoint = 'what-to-say';
    const started = Date.now();
    try {
      const events = await collect(generateTask(task, (_target, signal) => source.generate(request(signal), task)));
      return { events, ms: Date.now() - started };
    } catch (error) { return { error, ms: Date.now() - started }; }
    finally { task.close(); }
  };
  const first = await run();
  assert.equal(first.error?.name, 'GenerationTimeoutError');
  assert.equal(first.error.deadline, 'first-token');
  assert.ok(first.ms >= 40 && first.ms < 2000, `ended by the first-token limit, took ${first.ms} ms`);
  const retry = await run();
  assert.equal(retry.error, undefined);
  assert.equal(text(retry.events), 'Answer two.');
  assert.equal(retry.events.at(-1).status, 'completed');
});

test('generateOnce serves the source as a protocol without calling a client', async () => {
  position = 0;
  let sends = 0;
  const events = await collect(generateOnce(request(), { client: source, beforeSend: () => { sends++; } }));
  assert.equal(sends, 1);
  assert.equal(events.at(-1).status, 'completed');
  assert.equal(text(events), UNCOVERED_TEXT.en, 'no generation task is bound here, so the question is uncovered');
});
