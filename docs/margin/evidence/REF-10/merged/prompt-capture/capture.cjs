// Usage: node capture.cjs <repoRoot> <main|branch> <outFile>
// Captures what WhatToAnswerLLM.generateStream / PromptAssembler.assemble send toward the model.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const [root, variant, outFile] = process.argv.slice(2);
const dist = p => path.join(root, 'dist-electron/electron', p);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ref10-cap-'));

// electron stub (same shape the unit tests use)
const electronId = require.resolve('electron', { paths: [path.dirname(dist('LLMHelper.js'))] });
require.cache[electronId] = { id: electronId, filename: electronId, loaded: true,
  exports: { app: { getPath: () => userData, isPackaged: false, getVersion: () => '0.0.0' } } };

const { WhatToAnswerLLM } = require(dist('llm/WhatToAnswerLLM.js'));
const { PromptAssembler } = require(dist('services/context/PromptAssembler.js'));
const { LLMHelper } = require(dist('LLMHelper.js'));
const { GeminiPromptCache } = require(dist('llm/GeminiPromptCache.js'));

const IMAGE = path.join(__dirname, 'image.png');
if (!fs.existsSync(IMAGE)) fs.writeFileSync(IMAGE, Buffer.from('89504e470d0a1a0a', 'hex'));

// generateStream positional args differ only by the removed screenContext slot.
const args = (transcript, temporal, intent, images, question) =>
  variant === 'main' ? [transcript, temporal, intent, images, undefined, question] : [transcript, temporal, intent, images, question];
// streamChat positional args differ only by the removed ignoreKnowledgeMode slot.
const named = a => {
  const scopes = variant === 'main' ? a[6] : a[5];
  const rest = variant === 'main' ? a.slice(7) : a.slice(6);
  return { message: a[0], images: a[1], context: a[2], system: a[3], skipModeInjection: a[4], scopes, rest, ...(variant === 'main' ? { removedIgnoreKnowledgeMode: a[5] } : {}) };
};

const fakeHelper = (tier, extra = {}) => {
  const calls = [];
  return { calls, helper: {
    runGeneration: f => f(), runGenerationStream: f => f(),
    getCapabilities: () => ({ outputBudgetTokens: 2000, supportsImages: true }),
    getCurrentProvider: () => 'gemini', getCurrentModel: () => 'gemini-3.1-flash-lite', isLocalOnly: () => false,
    getPromptTier: () => tier, fitContextForCurrentModel: t => t, deniedDataScopes: () => [],
    async *streamChat(...a) { calls.push(a); yield 'ok'; }, ...extra,
  } };
};
const drain = async g => { let s = ''; for await (const c of g) s += c; return s; };

const temporal = { hasRecentResponses: true, previousResponses: ['Prior <answer> & phrase', 'Second prior answer'] };
const intent = { intent: 'answer_question', answerShape: 'short_script' };
const transcript = '[INTERVIEWER]: Tell me about a hash map.\n[ME]: Sure.\n[INTERVIEWER]: How does resizing work?';

async function levelA() {
  const out = {};
  const scenarios = {
    'A1 transcript only (full)': ['full', {}, [transcript]],
    'A2 tiny + images + question': ['tiny', {}, [transcript, temporal, intent, [IMAGE], 'How does resizing work?']],
    'A3 full + temporal + intent': ['full', {}, [transcript, temporal, intent, undefined, 'How does resizing work?']],
    'A4 profile_history refused': ['full', { deniedDataScopes: () => ['profile_history'] }, [transcript, temporal, intent]],
  };
  for (const [name, [tier, extra, a]] of Object.entries(scenarios)) {
    const { calls, helper } = fakeHelper(tier, extra);
    await drain(new WhatToAnswerLLM(helper).generateStream(...args(...a)));
    out[name] = calls.map(named).map(c => { const { removedIgnoreKnowledgeMode, ...keep } = c; return keep; });
    if (variant === 'main') out[name + ' (main-only ignoreKnowledgeMode values)'] = calls.map(c => c[5]);
  }
  return out;
}

// Real LLMHelper: streamChat -> _streamChatInner -> _streamChatBody -> selectedGeneration -> generateOnce.
const realHelper = (client, extra = {}) => Object.assign(Object.create(LLMHelper.prototype), {
  client, getProviderScopePolicy: () => ({}),
  selectedTarget: { provider: 'gemini', protocol: 'gemini', model: 'gemini-3.1-flash-lite' },
  currentModelId: 'gemini-3.1-flash-lite', aiResponseLanguage: 'auto',
  rateLimiters: { gemini: { acquire: async () => {} } },
  geminiPromptCache: new GeminiPromptCache(), withTimeout: v => v,
  injectLanguageInstruction: t => t, processResponse: t => t, logScopeFallback: () => {},
  processImage: async () => ({ mimeType: 'image/png', data: 'AAAA' }),
  ...extra,
});
const packet = text => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], text });
const scrub = v => JSON.parse(JSON.stringify(v, (k, x) => (k === 'signal' || k === 'abortSignal' || k === 'httpOptions') ? undefined : x));

async function levelB() {
  const out = {};
  const sdk = { 'B1 real helper, gemini, transcript only': [transcript], 'B2 real helper, gemini, image + question + temporal': [transcript, temporal, intent, [IMAGE], 'How does resizing work?'] };
  for (const [name, a] of Object.entries(sdk)) {
    const sent = [];
    const client = { models: { generateContentStream: async req => { sent.push(scrub(req)); return (async function* () { yield packet('answer'); })(); },
      generateContent: async req => { sent.push(scrub(req)); return packet('answer'); } } };
    const h = realHelper(client);
    const text = await drain(new WhatToAnswerLLM(h).generateStream(...args(...a)));
    out[name] = { sent, text };
  }
  // Practice mode: a demo's in-process source receives the full GenerateRequest (incl. dataScopes).
  const BRAND = Symbol.for('margin.practice.scripted-answer-source');
  const pr = { 'B3 practice demo what-to-say (scripted source)': [transcript, temporal, intent, undefined, 'How does resizing work?'],
    'B4 practice demo screenshot (scripted source)': [transcript, undefined, undefined, [IMAGE], undefined] };
  for (const [name, a] of Object.entries(pr)) {
    const requests = [];
    const source = { [BRAND]: true, async *generate(request) { requests.push(scrub(request)); yield { type: 'delta', text: 'scripted' }; yield { type: 'finish', status: 'completed', finishReason: 'stop' }; } };
    const h = realHelper(undefined);
    h.setPracticeAnswers(source);
    const text = await drain(new WhatToAnswerLLM(h).generateStream(...args(...a)));
    out[name] = { requests, text };
  }
  return out;
}

function assemble() {
  const out = {};
  const input = { transcript, currentQuestion: 'How does resizing work?', hasImages: true,
    priorResponses: temporal.previousResponses, intentContext: '<intent_and_shape>x</intent_and_shape>', systemPrompt: 'SYSTEM' };
  for (const budget of [1000, 8000]) out['assemble budget ' + budget] = new PromptAssembler().assemble({ ...input, tokenBudget: budget });
  return out;
}

(async () => {
  const result = { levelA: await levelA(), levelB: await levelB(), assemble: assemble() };
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
  fs.rmSync(userData, { recursive: true, force: true });
  console.log('ok', outFile);
})().catch(e => { console.error(e); process.exit(1); });
