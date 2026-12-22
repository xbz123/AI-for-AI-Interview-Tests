import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { languageRequest, latestLanguageRequest, decideAnswerLanguage } = createRequire(import.meta.url)('../../../dist-electron/electron/config/answerLanguage.js');

const standing = {
  English: ["Let's switch to English for this part of the interview.", "let's switch to English for this part of the interview", 'Let’s switch to English.',
    "OK, let's switch to English for this part.", "Thanks. Let's switch to English. What is a deadlock?", 'Can we switch to English from here?', "Let's continue in English.",
    'From now on, please answer in English.', 'Could you answer in English from now on?', "Let's switch to English if that's okay.",
    '换成英文', '好的，接下来我们换成英文。', '接下来请用英文回答', '接 下 来 都 用 英 文 回 答', '这个问题先到这里，我们下面用英语交流吧。', '那我们切换到英文', '换成英文吧。', '我们换英文吧', '咱们切英文吧', '接下来请全程使用英文',
    "Let's switch to English. Please introduce yourself in English.", '接下来我们换成英文吧。请用英文介绍一下你自己。', 'For the rest of the interview, please answer in English.', '接下来的几个问题，请用英文回答。',
    'Can you switch to English?', "I'd like to switch to English now.", "Let's just switch to English.", "We're going to switch to English.", "Let's go with English for the rest of the interview.", '之后的问题请用英文回答。'],
  Chinese: ['后面都换回中文回答。什么是内存泄漏？', '不好意思，接下来还是用中文吧。', "Let's switch to Mandarin.", "Let's go back to Chinese.", '我们还是说中文吧', '后面的问题都用普通话回答',
    '不用英文了，换回中文', '好，我们可以换回中文了', '接下来你可以用中文回答了', 'You can go back to Chinese now.', 'Okay, we can switch back to Chinese.', '接下来的题目请用中文回答。',
    '还是中文吧', '我们中文聊吧', '剩下的时间我们说回中文', "Let's use Chinese from now on.",
    '好，英文部分就到这里，接下来用中文回答就可以了', '后面用中文就行。', '可以说中文了。', '回到中文吧', 'You can speak Chinese now.', 'You can answer in Chinese now.'],
};
const once = {
  English: ['请用英文回答：什么是内存泄漏？', '用英文介绍一下你自己', '什么是死锁？请用英文回答', '什么是死锁，用英文', '能不能用英文解释一下死锁？', 'Please answer in English. 什么是死锁？', 'Can you introduce yourself in English?',
    // Alone or split off by the STT, a bare way of answering still belongs to one question.
    'Please answer in English.', '请用英语回答。', '用英文。', '你能用英文交流吗？', 'Can you talk in English?', 'In English?',
    '接下来请用英文介绍一下你自己', '用英文解释一下这两个方法都做了什么', '用英文讲讲你之后的职业规划',
    // Habits, not requests for the rest of the meeting.
    '我上一家公司是外企，我们都用英文沟通', '文档和代码注释，都用英文', '你们团队开会，都用英文吗？', '我们的规范是这样，数据库表名，以后都用英文。', '下一题请用英文回答。', '这道题用英文回答。', 'Can you answer the next question in English?'],
  Chinese: ['Please answer in Chinese. What does a mutex do?', 'What is a deadlock? Answer in Chinese please.', '用中文回答 What is a mutex?', '可以用中文回答吗？', '用中文解释一下下面这段代码', 'in Chinese.', 'You can answer in Chinese.'],
};
// Neither: the model is left to judge them.
const none = ['Can you speak English?', '你英文怎么样？', '你平时英文文档看得多吗？', '请讲讲中文分词', 'Explain how Chinese word segmentation works.', '把这句话翻译成英文', 'Translate this into English.',
  '用英语怎么说', '他说“接下来都用英文回答”', 'What does "switch to English" mean?', 'If needed, switch to English.', '如果需要，就换成英文', 'Switch to English mode keyboard', 'How do you switch to English on this keyboard?',
  '要不要换成英文？', '用英文文档有什么好处？', '我之前用英文写过论文', '什么是线程池？', 'English', '我们的产品后来换成英文界面了', 'We had to switch to English for our customers.',
  '比如用户点击按钮，切换到英文，页面怎么更新？', '切换到英文，页面怎么更新？', '这个变量名不规范，改成英文', '改成英文', 'For comments, we will use English.', 'We will use English for the rest of the fields.', "Let's use English for this part of the code.", 'open the menu, then we can switch to English',
  'After login, you can go back to Chinese.', '提示词一开始用中文写，效果一般，后面改成英文，准确率就上来了。', "We'll switch to English for the last part.", "We'll switch to English for the next round.", '我们的文档后面都用英文写', '我们把界面改成中文了', '用户可以切换到英文', 'so we switched to English', "Let's use English stop words.", '用户如果选了英文，就切换到英文，这个国际化怎么做？',
  'Suppose I open the settings, switch to Chinese, and reload the page. What should happen?', '切换到中文、英文、日文的时候字体怎么加载？', '数据库里存的是编码，展示的时候，再转成中文',
  '用中文描述的 prompt 效果会不会更差？', '用中文、英文语料混合训练有什么问题？',
  '语音识别中文的准确率怎么提升？', '代码里不要用中文命名', '请分别用中文和英文写一个 prompt', "We don't support Chinese yet.", '为什么数据库字段名不用中文？', '我平时不用英文写注释',
  '不要用中文标点', 'How do you remove stop words in English text?', "Don't worry about English grammar.", '不用中文分词怎么做检索？', "I don't speak English at work."];
// A rejected language ends an older standing request without naming a new one.
const rejected = ['别用英文回答', '不要换成英文', "Don't switch to English.", '不用英文了', "Please don't answer in English anymore.", '不需要用英文了', "Let's stop using English.", '换成英文吧。算了，不用英文了。', "Let's switch to English. Actually no, don't switch to English."];

test('answer language: clear requests are read, with or without punctuation, capitals and fillers; topics, abilities, translations, quotes and conditions are not', () => {
  for (const [language, lines] of Object.entries(standing)) for (const line of lines) assert.deepEqual(languageRequest(line), { language, standing: true }, line);
  for (const [language, lines] of Object.entries(once)) for (const line of lines) assert.deepEqual(languageRequest(line), { language, standing: false }, line);
  for (const line of none) assert.equal(languageRequest(line), undefined, line);
  for (const line of rejected) assert.deepEqual(languageRequest(line), { standing: true }, line);
});

test('answer language: the latest standing request of the interviewer or the user holds until it is changed', () => {
  const row = (speaker, text, timestamp) => ({ speaker, text, timestamp });
  const rows = [row('interviewer', "Let's switch to English.", 10), row('user', '用中文介绍一下你自己', 20), row('assistant', '接下来都用中文回答', 30), row('interviewer', '你中文怎么样？', 40)];
  assert.deepEqual(latestLanguageRequest(rows), { language: 'English', timestamp: 10, once: { language: 'Chinese', timestamp: 20 } });
  // By time, not by position: a late final may be stored after newer rows.
  assert.deepEqual(latestLanguageRequest([row('user', '接下来还是用中文吧', 50), ...rows]), { language: 'Chinese', timestamp: 50 });
  assert.equal(latestLanguageRequest([...rows, row('interviewer', '别用英文回答了', 60)])?.language, undefined);
  assert.equal(latestLanguageRequest([row('interviewer', '什么是死锁？', 1)]), undefined);
  assert.equal(latestLanguageRequest([row('interviewer', '请介绍一下你自己。', 1), row('interviewer', '用英文回答。', 2)]).language, undefined, 'the same words split into two rows mean the same');
  // Moving to the other language in words not read for certain ends the older request; a topic does not.
  const english = row('interviewer', "Let's switch to English.", 10);
  for (const line of ['咱们中文来吧', '中文回答就好', '可以换成中文吗？', '英语环节结束了', 'Alright, Chinese please.', '剩下的用中文来就可以', 'Feel free to answer in Chinese.', 'We could do the rest in Chinese now'])
    assert.equal(latestLanguageRequest([english, row('interviewer', line, 20)]).language, undefined, line);
  for (const line of ['接下来介绍一下中文分词', '你们的 OCR 识别中文效果好吗', 'How do you tokenize Chinese text?', '请分别用中文和英文写一个 prompt', '后面我会用中文文档举例', '中文用户占多少', '这个功能支持中文吗', '这个界面可以换成中文吗', '我英文环节准备得不多', '接下来都用英文回答就可以了'])
    assert.equal(latestLanguageRequest([english, row('interviewer', line, 20)]).language, 'English', line);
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
    // A request in other words for this question is left to the model, never overruled by the older one.
    ...['什么是死锁？用中文简单回答一下', '请用中文做个自我介绍', '把刚才的回答翻译成中文', 'Explain deadlock in Chinese please.', 'Give me the answer in Chinese: what is a mutex?'].map(line => [line, { request: english }, undefined]),
    // The same for a request heard for the question not answered yet; once answered, the standing one is back.
    ['什么是死锁？', { request: { ...english, once: { language: 'Chinese', timestamp: 15 } } }, undefined],
    ['什么是死锁？', { request: { ...english, once: { language: 'Chinese', timestamp: 15 } }, lastAnswer: answer(zh, 20) }, 'English'],
    ['什么是死锁？', { request: { ...english, once: { language: 'English', timestamp: 15 } } }, 'English'],
    // Asked for after the answer, if only for one question: the revision does not go back to the answer's language.
    ['再短一点', { request: { timestamp: 30, once: { language: 'English', timestamp: 30 } }, lastAnswer: answer(zh, 20) }, undefined],
    // The answer's language is unclear: not the older request either.
    ['再短一点', { request: english, lastAnswer: answer('写时复制（copy on write）是指多个进程先共享同一份内存。', 20) }, undefined],
  ];
  for (const [question, evidence, expected] of cases) assert.equal(decideAnswerLanguage(question, evidence)?.language, expected, `${question} ${JSON.stringify(evidence)}`);
  for (const line of ['再短一点', '再简洁一些吧', '能不能更详细一点？', '太长了，短一点', '换个说法', '简化一下这个回答', 'Shorter, please', 'Can you make it a bit more concise?', 'Rephrase that', 'Shorten the answer'])
    assert.equal(decideAnswerLanguage(line, { lastAnswer: answer(en, 5) })?.language, 'English', line);
  for (const line of ['怎么让 SQL 查询更简单一点？', '详细介绍一下线程池', 'How do you make a query shorter?', '短连接和长连接有什么区别？'])
    assert.equal(decideAnswerLanguage(line, { lastAnswer: answer(en, 5) }), undefined, line);
});

test('answer language: a request the transcription ran together with the next question is read; what may belong to the question is not', () => {
  const joined = {
    English: ["let's switch to English for this part of the interview 请问什么是内存泄漏？", "Let's switch to English for this part of the interview 线程和进程有什么区别？", "Let's switch to English 为什么要用索引？",
      "Let's switch to English what is a mutex", "OK let's switch to English please introduce yourself", "Let's continue in English can you explain deadlock?", 'From now on please answer in English what is a deadlock?',
      '我们换成英文吧请介绍一下你自己', '我们换成英文吧线程池有什么好处', '好的，我们换成英文吧 请介绍一下你自己。', '这个问题先到这里，我们下面用英语交流吧请问什么是死锁？', '接下来用英文回答请问什么是死锁', '接下来用英文回答什么是死锁', '我们换成英文请介绍一下你自己', '我们换成英文第一个问题什么是死锁',
      '接下来用英文回答 What is a mutex?', '我们换成英文吧 what is a mutex', '我们换成英文吧请用英文介绍一下你自己',
      'Can you switch to English what is a mutex?', "We'll continue in English what is a mutex", 'Could you please switch to English 请介绍一下你自己', "Let's switch to English let's start with your project", "Let's switch to English and then introduce yourself", "Let's switch to English um what is a mutex",
      '全程用英文回答请问什么是死锁', '剩下的部分用英文请介绍一下你自己', 'For the rest of the interview please answer in English what is a mutex', '你可以用英文回答了请问什么是死锁',
      "不用中文了 let's switch to English", "Don't answer in Chinese let's switch to English what is a mutex", `Let's switch to English what is ${'a very long question about locks '.repeat(8)}`],
    Chinese: ['接下来还是用中文吧请问什么是死锁', "Let's go back to Chinese what is a mutex?", '不用英文了换回中文吧请介绍一下你的项目'],
  };
  for (const [language, lines] of Object.entries(joined)) for (const line of lines) assert.deepEqual(languageRequest(line), { language, standing: true }, line);
  for (const line of ['不用英文了线程池有什么好处', '别用英文回答请问什么是死锁', "Don't answer in English anymore what is a mutex?"]) assert.deepEqual(languageRequest(line), { standing: true }, line);
  // About a page or a text, or the language of one question only.
  for (const line of ['切换到英文怎么实现', '切换到英文请问页面怎么更新', '现在切换到英文怎么实现', '我们切换到英文为什么会乱码', '我们换成英文界面有什么好处', "Let's switch to English 界面怎么更新", "Let's use English stop words what is the effect?", "Let's switch to English when the user clicks the button",
    'so we can switch to English how does the page update', '接下来用英文怎么说这个词', '接下来用英文请求接口', '他说我们换成英文吧请问这样合适吗', '如果我们换成英文吧请问页面怎么更新', '不用英文了吗',
    '接下来用英文第一个字母排序', '我们切换到英文第一次加载很慢', '我们切换到English怎么实现', '我们切换到英文首先要加载语言包', '数据库表名，以后都用英文请注意大小写', 'Please switch to English how does the page update',
    '下面请用英文回答第二个问题', '接下来用英文回答下一个问题', '下面请你用英文讲第一个项目', '接下来用英文说什么是死锁', '接下来这道题用英文回答 What is a mutex?',
    '不要用English变量名，改成中文', "let's use English 说明文档当语料", "let's switch to English 介绍页怎么更新", "let's use English how-to guides as the corpus", '下面用英文回答 the first question', '下面用英文讲 what is a mutex', 'Can you switch to English for this question what is a mutex'])
    assert.notEqual(languageRequest(line)?.standing, true, line);
  assert.deepEqual(languageRequest('接下来用英文回答，不要用English缩写'), { language: 'English', standing: true });
  assert.deepEqual(languageRequest('接下来请用英文介绍一下你自己'), { language: 'English', standing: false });

  // Held for the meeting like any other request; too unclear to hold, it still ends the older one.
  const row = (text, timestamp) => ({ speaker: 'interviewer', text, timestamp });
  assert.deepEqual(latestLanguageRequest([row('接下来用中文回答', 10), row("let's switch to English for this part of the interview 请问什么是内存泄漏？", 20)]), { language: 'English', timestamp: 20 });
  for (const line of ['我们换成英文线程池有什么好处', "Let's switch to English 线程池有什么好处", '接下来用英文回答 HTTP是什么', '下面请用英文回答第二个问题', 'Please switch to English what is a mutex?'])
    assert.equal(latestLanguageRequest([row('接下来用中文回答', 10), row(line, 20)]).language, undefined, line);
  for (const line of ['接下来都用英文文档举例', '后面我们用英文数据集微调', '接下来请用英文介绍一下你自己', '接下来这道题用英文回答 What is a mutex?', '切换到英文怎么实现',
    'please switch to English for this question', '我们换成英文回答这道题', '如果用户的系统是英文，我们切换到英文页面，怎么避免闪烁？', "When the user picks English, can you switch to English strings without a reload?", '不要用Chinese变量名'])
    assert.equal(latestLanguageRequest([row('接下来用中文回答', 10), row(line, 20)]).language, 'Chinese', line);
});

test('answer language: long or repetitive speech is scanned in linear time', () => {
  for (const text of ['好的问题'.repeat(2000) + '英文', 'ok so now well and then please '.repeat(400) + 'english docs', '接下来都还是我们就'.repeat(800) + '中文', "let's switch to English " + 'please what is '.repeat(2000), '我们换成英文吧'.repeat(3000), '接下来我们还是用英文请'.repeat(3000)]) {
    const started = Date.now();
    languageRequest(text);
    assert.ok(Date.now() - started < 1000, text.slice(0, 20));
  }
});
