// What to Answer sends the interviewer's latest words as the explicit question and reports them
// with the answer events; without interviewer speech it keeps inferring from the transcript.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { GenerationTask } = require('../../../dist-electron/electron/llm/generateTask.js');
const { IntelligenceEngine } = require('../../../dist-electron/electron/IntelligenceEngine.js');
const { SessionTracker } = require('../../../dist-electron/electron/SessionTracker.js');
const { PromptAssembler } = require('../../../dist-electron/electron/services/context/PromptAssembler.js');
const { latestInterviewerQuestion } = require('../../../dist-electron/electron/llm/answerGeneration.js');
const { prepareTranscriptForWhatToAnswer } = require('../../../dist-electron/electron/llm/transcriptCleaner.js');
const { insertWhatToSayQuestionMessages } = await import('../../../src/lib/overlayMessagePersistence.mjs');

class StubLLMHelper {
  getCurrentGenerationTask() { return undefined; }
  async runGeneration(factory, _kind, _signal, task) { try { return await factory(); } finally { task?.close(); } }
  beginGenerationTask() { return new GenerationTask({ provider: 'synthetic', model: 'stub' }); }
  getTaskMetadata(task) { return { requestId: task.requestId, provider: 'synthetic', model: 'stub', attempts: 0, partial: false }; }
  runGenerationStream(factory) { return factory(); }
  getSettingsManager() { return { get: () => null, set: () => {} }; }
}

const segment = (key, channel, text, firstSeenAt, final = true) => ({ key, channel, text, final, revision: 1, firstSeenAt });
const speech = (cutoffAt, user, interviewer) => ({ sessionId: 'meeting', cutoffAt, frozenAt: cutoffAt + 10,
  channels: { user: { segments: user, reason: 'complete' }, interviewer: { segments: interviewer, reason: 'deadline' } } });

/** Runs a manual What to Answer press over the frozen view and records what the model and renderer get. */
async function press(build) {
  const session = new SessionTracker();
  const cutoff = Date.now();
  const frozen = build(session, cutoff);
  const view = session.frozenView(frozen, session.captureBase(cutoff));
  const engine = new IntelligenceEngine(new StubLLMHelper(), session);
  const calls = [], tokens = [], finals = [];
  engine.whatToAnswerLLM = {
    async *generateStream(transcript, _images, currentQuestion) {
      calls.push({ transcript, currentQuestion });
      yield 'ANSWER';
    },
  };
  engine.on('suggested_answer_token', (_token, question) => tokens.push(question));
  engine.on('suggested_answer', (_answer, question) => finals.push(question));
  const answer = await engine.runWhatShouldISayInner(undefined, 0.8, undefined, { manual: true, view });
  assert.equal(answer, 'ANSWER');
  assert.equal(calls.length, 1);
  return { ...calls[0], tokens, finals };
}

test('the interviewer\'s last four final turns, oldest first, are the question; the transcript keeps the rest', async () => {
  const result = await press((session, cutoff) => {
    ['Q1 earlier topic', 'Q2 tell me about caching', 'Q3 which eviction policy', 'Q4 and why LRU'].forEach((text, i) =>
      session.handleTranscript({ speaker: 'interviewer', text, timestamp: cutoff - 9000 + i * 1000, final: true }));
    session.handleTranscript({ speaker: 'user', text: 'my own words', timestamp: cutoff - 4500, final: true });
    session.handleTranscript({ speaker: 'interviewer', text: 'Q5 under memory pressure?', timestamp: cutoff - 4000, final: true });
    return speech(cutoff, [], []);
  });
  const expected = 'Q2 tell me about caching\nQ3 which eviction policy\nQ4 and why LRU\nQ5 under memory pressure?';
  assert.equal(result.currentQuestion, expected);
  assert.match(result.transcript, /Q1 earlier topic/i, 'older turns stay as background');
  assert.doesNotMatch(result.transcript, /Q5/i, 'the question is not repeated there');
  assert.deepEqual([...new Set(result.tokens)], [expected]);
  assert.deepEqual(result.finals, [expected]);

  const packet = new PromptAssembler().assemble({ transcript: 'BACKGROUND', currentQuestion: result.currentQuestion, tokenBudget: 4000, systemPrompt: '' });
  assert.match(packet.userMessage, /<transcript[\s\S]*<\/transcript>[\s\S]*<current_question[^>]*>[\s\S]*Q5 under memory pressure\?[\s\S]*<\/current_question>$/);
  assert.match(packet.userMessage, /latest words, oldest first\. Answer only the newest complete question; the transcript is background/);
  const withImage = new PromptAssembler().assemble({ transcript: 'BACKGROUND', currentQuestion: result.currentQuestion, hasImages: true, tokenBudget: 4000, systemPrompt: '' });
  assert.match(withImage.userMessage, /only to understand what is being asked; the attached screenshot is the primary request/);
  assert.doesNotMatch(withImage.userMessage, /Answer only the newest complete question/);

  // The renderer shows the same words just above the answer row.
  const rows = insertWhatToSayQuestionMessages([{ id: 'answer', role: 'system', text: '' }], 'answer', result.finals[0], 'q');
  assert.deepEqual(rows.map(row => [row.role, row.text]), [['interviewer', expected], ['system', '']]);
});

test('only words certainly heard before are left out of the question', () => {
  const items = rows => rows.map(([segmentId, text], i) => ({ role: 'interviewer', segmentId, text, timestamp: i }));
  const ask = (now, before) => latestInterviewerQuestion(items(now), new Map(before)).question;
  // Heard, then the same words again with other punctuation, or with a sentence after them.
  assert.equal(ask([['a', '解释线程池。'], ['b', '什么是死锁？']], [['a', '解释线程池']]), '什么是死锁？');
  assert.equal(ask([['a', '解释线程池。什么是死锁？']], [['a', '解释线程池']]), '什么是死锁？');
  // Any changed word keeps the whole text, and what is new always stays.
  for (const [before, now, expected = now] of [
    ['解释一下数据库事务的隔离级别', '解释事务隔离。为什么？'],
    ['最多允许 10 个连接？', '最多允许 100 个连接？'],
    ['限制是 1.5 秒？', '限制是 15 秒？'],
    ['Why C?', 'Why C++?'],
    ['为什么用 Redis？', '为什么用 MySQL？'],
    ['How would you design a cat', 'How would you design a category service?'],
    ['什么是 JavaScript', '什么是 Java？'],
    ['上限是 100', '上限是 10。'],
    ['讲讲 Redis。为什么快', '讲讲 Redis。为什么？那 MySQL 呢？', '为什么？那 MySQL 呢？'],
    ['Would you use a cache, e.g. Redis', 'Would you use a cache, e.g. Redis or Memcached?'],
    ['Explain X. How would you', 'Explain X. How would you test it? And Y?', 'How would you test it? And Y?'],
  ]) assert.equal(ask([['a', now]], [['a', before]]), expected);
  // The same words asked again in a new segment are a new request.
  assert.equal(ask([['a', '什么是死锁？'], ['b', '什么是死锁？']], [['a', '什么是死锁？']]), '什么是死锁？');
  // Doubao moves the end of the open sentence to a new segment when it finalizes the first part.
  assert.equal(ask([['a', '解释线程池。'], ['b', '什么是死锁？什么是哈希表？']], [['a', '解释线程池。什么是死锁？']]), '什么是哈希表？');
  // Also where the open sentence had a comma or nothing between them, or no end yet.
  for (const heard of ['解释线程池，什么是死锁？', '解释线程池什么是死锁？', "let's switch to English请问什么是死锁"]) {
    const first = heard.split(/，?(?:什么|请问)/)[0], rest = heard.slice(first.length).replace(/^，|？$/g, '');
    assert.equal(ask([['a', `${first}。`], ['b', `${rest}？什么是哈希表？`]], [['a', heard]]), '什么是哈希表？', heard);
    assert.equal(ask([['a', `${first}。`], ['b', '换个话题，什么是哈希表？']], [['a', heard]]), `${first}。\n换个话题，什么是哈希表？`, 'the rest did not follow: a correction');
  }
  // Only the next segment takes that end: the same words later are a new question.
  assert.equal(ask([['a', '解释线程池。'], ['b', '为什么？'], ['c', '再讲讲死锁。'], ['d', '为什么？']], [['a', '解释线程池。为什么？']]), '再讲讲死锁。\n为什么？');
  // Acknowledgements neither push the question out nor replace it.
  const acks = ['嗯。', '好。', '明白了。', 'Makes sense.', '是的。'].map((text, i) => [`k${i}`, text]);
  assert.match(ask([['a', '解释线程池。'], ['b', '为什么？'], ...acks], [['a', '解释线程池。']]), /^为什么？\n嗯。/);
  assert.match(ask([['a', '解释线程池。'], ...acks], [['a', '解释线程池。']]), /^解释线程池。\n嗯。/, 'nothing new: the last question again');
  // A pause cut the sentence: its first half is asked with the rest.
  assert.equal(ask([['a', 'How would you design'], ['b', 'a rate limiter?']], [['a', 'How would you design']]), 'How would you design\na rate limiter?');
  const cut = latestInterviewerQuestion(items([['a', 'Explain X. What is Y?']]), new Map([['a', 'Explain X.']]));
  assert.deepEqual([cut.question, cut.background.map(item => item.text)], ['What is Y?', ['Explain X.']]);
  assert.match(prepareTranscriptForWhatToAnswer(items([['a', 'CAP？']])), /cap？/, 'a short answered question stays in the background');
});

test('an unfinished interviewer turn frozen at the press is the question', async () => {
  const result = await press((_session, cutoff) => speech(cutoff, [],
    [segment('interviewer:1:a', 'interviewer', 'How would you shard this', cutoff - 300, false)]));
  assert.equal(result.currentQuestion, 'How would you shard this');
  assert.deepEqual(result.finals, ['How would you shard this']);
});

test('without interviewer speech nothing is named and no bubble is shown, as before', async () => {
  const result = await press((_session, cutoff) => speech(cutoff, [segment('user:1:a', 'user', 'thinking aloud', cutoff - 300)], []));
  assert.equal(result.currentQuestion, undefined);
  assert.deepEqual([...new Set(result.tokens)], ['inferred']);
  assert.deepEqual(result.finals, ['What to Answer']);
  const rows = [{ id: 'answer', role: 'system', text: '' }];
  assert.equal(insertWhatToSayQuestionMessages(rows, 'answer', result.finals[0], 'q'), rows);
  const packet = new PromptAssembler().assemble({ transcript: 'BACKGROUND', tokenBudget: 4000, systemPrompt: '' });
  assert.doesNotMatch(packet.userMessage, /current_question/);
});
