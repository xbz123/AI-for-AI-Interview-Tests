import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { languageRequest, latestLanguageRequest, decideAnswerLanguage } = createRequire(import.meta.url)('../../../dist-electron/electron/config/answerLanguage.js');

const standing = {
  English: ["Let's switch to English for this part of the interview.", "let's switch to English for this part of the interview", 'Let’s switch to English.',
    "OK, let's switch to English for this part.", "Thanks. Let's switch to English. What is a deadlock?", 'Can we switch to English from here?', "Let's continue in English.",
    'From now on, please answer in English.', 'Please answer in English.', 'Could you answer in English from now on?', "Let's switch to English if that's okay.",
    '换成英文', '好的，接下来我们换成英文。', '接下来请用英文回答', '接 下 来 都 用 英 文 回 答', '这个问题先到这里，我们下面用英语交流吧。', '那我们切换到英文', '请用英语回答。'],
  Chinese: ['后面都换回中文回答。什么是内存泄漏？', '不好意思，接下来还是用中文吧。', "Let's switch to Mandarin.", "Let's go back to Chinese.", '我们还是说中文吧', '后面的问题都用普通话回答',
    '不用英文了，换回中文'],
};
const once = {
  English: ['请用英文回答：什么是内存泄漏？', '用英文介绍一下你自己', '什么是死锁？请用英文回答', '什么是死锁，用英文', '能不能用英文解释一下死锁？', 'Please answer in English. 什么是死锁？', 'Can you introduce yourself in English?'],
  Chinese: ['Please answer in Chinese. What does a mutex do?', 'What is a deadlock? Answer in Chinese please.', '用中文回答 What is a mutex?'],
};
// Neither: the model is left to judge them.
const none = ['Can you speak English?', '你英文怎么样？', '你平时英文文档看得多吗？', '请讲讲中文分词', 'Explain how Chinese word segmentation works.', '把这句话翻译成英文', 'Translate this into English.',
  '用英语怎么说', '他说“接下来都用英文回答”', 'What does "switch to English" mean?', 'If needed, switch to English.', '如果需要，就换成英文', 'Switch to English mode keyboard', 'How do you switch to English on this keyboard?',
  '要不要换成英文？', '用英文文档有什么好处？', '我之前用英文写过论文', '什么是线程池？', 'English', '我们的产品后来换成英文界面了', 'We had to switch to English for our customers.'];
// A rejected language ends an older standing request without naming a new one.
const rejected = ['别用英文回答', '不要换成英文', "Don't switch to English.", '不用英文了', "Please don't answer in English anymore."];

test('answer language: clear requests are read, with or without punctuation, capitals and fillers; topics, abilities, translations, quotes and conditions are not', () => {
  for (const [language, lines] of Object.entries(standing)) for (const line of lines) assert.deepEqual(languageRequest(line), { language, standing: true }, line);
  for (const [language, lines] of Object.entries(once)) for (const line of lines) assert.deepEqual(languageRequest(line), { language, standing: false }, line);
  for (const line of none) assert.equal(languageRequest(line), undefined, line);
  for (const line of rejected) assert.deepEqual(languageRequest(line), { standing: true }, line);
});

test('answer language: the latest standing request of the interviewer or the user holds until it is changed', () => {
  const row = (speaker, text, timestamp) => ({ speaker, text, timestamp });
  const rows = [row('interviewer', "Let's switch to English.", 10), row('user', '用中文介绍一下你自己', 20), row('assistant', '接下来都用中文回答', 30), row('interviewer', '你中文怎么样？', 40)];
  assert.deepEqual(latestLanguageRequest(rows), { language: 'English', timestamp: 10 });
  // By time, not by position: a late final may be stored after newer rows.
  assert.deepEqual(latestLanguageRequest([row('user', '接下来还是用中文吧', 50), ...rows]), { language: 'Chinese', timestamp: 50 });
  assert.equal(latestLanguageRequest([...rows, row('interviewer', '别用英文回答了', 60)])?.language, undefined);
  assert.equal(latestLanguageRequest([row('interviewer', '什么是死锁？', 1)]), undefined);
});

test('answer language: the current question first, then a revision keeps the answer\'s language unless a switch came after it, then the standing request', () => {
  const english = { language: 'English', timestamp: 10 };
  const answer = (text, timestamp) => ({ text, timestamp });
  const zh = '死锁是指一组进程互相等待对方占有的资源。', en = 'A deadlock is a state where the processes wait on each other.';
  const cases = [
    ['线程池有什么好处？', {}, undefined],
    ['线程池有什么好处？', { request: english }, 'English'],
    ['请用中文回答：什么是死锁？', { request: english }, 'Chinese'],
    ['再短一点', {}, undefined],
    ['再短一点', { lastAnswer: answer(en, 5) }, 'English'],
    ['Make it shorter.', { lastAnswer: answer(zh, 5) }, 'Chinese'],
    // A one-off Chinese answer after the switch to English is shortened in Chinese; a switch after the answer wins.
    ['再短一点', { request: english, lastAnswer: answer(zh, 20) }, 'Chinese'],
    ['再短一点', { request: english, lastAnswer: answer(zh, 5) }, 'English'],
    ['再短一点，用中文', { request: english, lastAnswer: answer(en, 20) }, 'Chinese'],
    ['线程池有什么好处？', { request: { timestamp: 30 }, lastAnswer: answer(en, 20) }, undefined],
  ];
  for (const [question, evidence, expected] of cases) assert.equal(decideAnswerLanguage(question, evidence)?.language, expected, `${question} ${JSON.stringify(evidence)}`);
  for (const line of ['再短一点', '再简洁一些吧', '能不能更详细一点？', '太长了，短一点', '换个说法', '简化一下这个回答', 'Shorter, please', 'Can you make it a bit more concise?', 'Rephrase that', 'Shorten the answer'])
    assert.equal(decideAnswerLanguage(line, { lastAnswer: answer(en, 5) })?.language, 'English', line);
  for (const line of ['怎么让 SQL 查询更简单一点？', '详细介绍一下线程池', 'How do you make a query shorter?', '短连接和长连接有什么区别？'])
    assert.equal(decideAnswerLanguage(line, { lastAnswer: answer(en, 5) }), undefined, line);
});
