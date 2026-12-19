import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// Prompt caching of Local Context and the one cache-usage log line, all on mock clients with synthetic text.
const require = createRequire(import.meta.url);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-cache-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const electronId = require.resolve('electron');
const previous = require.cache[electronId];
require.cache[electronId] = { id: electronId, filename: electronId, loaded: true, exports: { app: { getPath: () => root, isPackaged: false } } };
let LLMHelper;
try { ({ LLMHelper } = require('../../../dist-electron/electron/LLMHelper.js')); }
finally { if (previous) require.cache[electronId] = previous; else delete require.cache[electronId]; }
const { generateOnce } = require('../../../dist-electron/electron/llm/generateOnce.js');
const { attachLocalContext } = require('../../../dist-electron/electron/llm/localContextRequest.js');
const { normalizeCacheUsage, formatCacheUsage } = require('../../../dist-electron/electron/llm/cacheUsage.js');
const { LocalContextStore } = require('../../../dist-electron/electron/services/LocalContextStore.js');

const REFERENCE = 'SYNTHETIC_REFERENCE_BODY';
const LONG_SYSTEM = 'SYNTHETIC SYSTEM RULE. '.repeat(2000);
const store = new LocalContextStore(path.join(root, 'local-context.json'));
const setReference = content => {
  for (const entry of store.list()) store.remove(entry.id);
  if (content === undefined) return;
  const file = path.join(root, 'reference.txt');
  fs.writeFileSync(file, content);
  store.addFiles([file]);
};
const drain = async source => { const events = []; for await (const event of source) events.push(event); return events; };
const collect = async source => { let text = ''; for await (const chunk of source) text += chunk; return text; };
const claudeEvents = () => [
  { type: 'message_start', message: { usage: { input_tokens: 12, cache_read_input_tokens: 900, cache_creation_input_tokens: 0, output_tokens: 1 } } },
  { type: 'content_block_delta', delta: { type: 'text_delta', text: 'ANSWER' } },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3, input_tokens: null, cache_read_input_tokens: null } },
  { type: 'message_stop' },
];
const chatEvents = () => [
  { choices: [{ delta: { content: 'ANSWER' } }], usage: null },
  { choices: [{ delta: {}, finish_reason: 'stop' }], usage: null },
  { choices: [], usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 64 } } },
];
const sent = [];
const recorder = respond => async body => { sent.push(body); return respond(body); };
const chatClient = { chat: { completions: { create: recorder(body => body.stream ? chatEvents()
  : { choices: [{ message: { content: 'ANSWER' }, finish_reason: 'stop' }] }) } } };
const helperFor = target => Object.assign(Object.create(LLMHelper.prototype), {
  selectedTarget: target, currentModelId: target.model, aiResponseLanguage: 'auto', customNotes: '',
  getProviderScopePolicy: () => ({}),
  claudeClient: { messages: { create: recorder(claudeEvents) } },
  openaiClient: chatClient, deepseekClient: chatClient, groqClient: chatClient,
  gatewayClients: new Map([['gw-messages', { messages: { create: recorder(claudeEvents) } }], ['gw-chat', chatClient]]),
});
const send = async (target, system, stream = true) => {
  const before = sent.length;
  assert.equal(await collect(helperFor(target).selectedGeneration('SYNTHETIC QUESTION', undefined, system, stream, 'answer')), 'ANSWER');
  assert.equal(sent.length, before + 1, 'exactly one send');
  return sent.at(-1);
};
const CLAUDE = { provider: 'claude', protocol: 'messages', model: 'claude-sonnet-4-6' };
const OPENAI = { provider: 'openai', protocol: 'chat-completions', model: 'gpt-4o' };
const cacheMarks = value => JSON.stringify(value).split('cache_control').length - 1;

test('Claude official + Local Context: only the Local Context turn carries a breakpoint; system is unchanged', async () => {
  setReference(REFERENCE);
  for (const [system, systemMarks] of [[LONG_SYSTEM, 1], ['SHORT SYSTEM', 0], [undefined, 0]]) {
    const body = await send(CLAUDE, system);
    const [reference, question] = body.messages;
    assert.match(JSON.stringify(reference), new RegExp(REFERENCE));
    assert.deepEqual(reference.content.at(-1).cache_control, { type: 'ephemeral' });
    assert.match(JSON.stringify(question), /SYNTHETIC QUESTION/);
    assert.equal(cacheMarks(question), 0, 'the question turn is never a breakpoint');
    assert.equal(cacheMarks(body.system ?? ''), systemMarks, 'system breakpoint follows the existing rule');
    if (system) assert.ok(Array.isArray(body.system));
    else assert.equal(body.system, undefined);
    assert.ok(cacheMarks(body) <= 2, 'at most system + Local Context');
    assert.doesNotMatch(JSON.stringify(body), /stablePrefixTurns|cacheStablePrefix/);
  }
});

test('Claude official: the answer-language block is its own uncached block and appears once, in every setting', async () => {
  setReference(undefined);
  for (const language of ['auto', 'English', 'Chinese']) {
    const helper = Object.assign(helperFor(CLAUDE), { aiResponseLanguage: language });
    assert.equal(await collect(helper.streamChat('SYNTHETIC QUESTION', undefined, undefined, LONG_SYSTEM, true)), 'ANSWER');
    const [body, suffix, ...rest] = sent.at(-1).system;
    assert.equal(rest.length, 0);
    assert.equal(body.text, LONG_SYSTEM, 'the cached prefix does not depend on the language');
    assert.deepEqual(body.cache_control, { type: 'ephemeral' });
    assert.match(suffix.text, /^\[ANSWER LANGUAGE\]\n[^[]+\n\[END ANSWER LANGUAGE\]$/);
    assert.equal(suffix.cache_control, undefined);
    if (language !== 'auto') assert.match(suffix.text, new RegExp(`\\nAnswer in ${language}, even when `));
  }
});

test('Claude without Local Context, or through a custom gateway, sends no message breakpoint', async () => {
  setReference(undefined);
  assert.equal(cacheMarks((await send(CLAUDE, 'SHORT SYSTEM')).messages), 0);
  setReference(REFERENCE);
  const gateway = { provider: 'gateway', gatewayId: 'gw-messages', protocol: 'messages', model: 'claude-sonnet-4-6' };
  const body = await send(gateway, LONG_SYSTEM);
  assert.match(JSON.stringify(body.messages[0]), new RegExp(REFERENCE));
  assert.equal(cacheMarks(body), 0, 'a gateway gets neither system nor message breakpoints');
});

test('chat-completions, responses and gemini never carry the new fields or cache_control', async () => {
  const request = protocol => attachLocalContext({ protocol, purpose: 'answer', model: 'synthetic-model', contents: 'SYNTHETIC QUESTION',
    systemInstruction: 'SYNTHETIC SYSTEM', maxOutputTokens: 64, dataScopes: [], stream: false,
    providerOptions: { cacheStablePrefix: true, stream_options: { include_usage: true } } }, [{ id: 'x', name: 'r.txt', content: REFERENCE }]);
  assert.equal(request('chat-completions').stablePrefixTurns, 1);
  const bodies = [];
  const clients = {
    'chat-completions': { chat: { completions: { create: async body => { bodies.push(body); return { choices: [{ message: { content: 'A' }, finish_reason: 'stop' }] }; } } } },
    responses: { responses: { create: async body => { bodies.push(body); return { status: 'completed', output: [{ content: [{ type: 'output_text', text: 'A' }] }] }; } } },
    gemini: { models: { generateContent: async body => { bodies.push(body); return { candidates: [{ content: { parts: [{ text: 'A' }] }, finishReason: 'STOP' }] }; } } },
  };
  for (const protocol of Object.keys(clients)) {
    const events = await drain(generateOnce(request(protocol), { beforeSend() {}, client: clients[protocol] }));
    assert.equal(events.at(-1).status, 'completed', protocol);
    const wire = JSON.stringify(bodies.at(-1));
    assert.match(wire, new RegExp(REFERENCE), protocol);
    assert.doesNotMatch(wire, /stablePrefixTurns|cacheStablePrefix|cache_control|stream_options|include_usage/, protocol);
  }
});

test('OpenAI prompt_cache_key covers Local Context: stable when unchanged, new when it changes, present without system', async () => {
  setReference(REFERENCE);
  const first = (await send(OPENAI, 'SYNTHETIC SYSTEM')).prompt_cache_key;
  assert.match(first, /^[0-9a-f]{32}$/);
  assert.equal((await send(OPENAI, 'SYNTHETIC SYSTEM')).prompt_cache_key, first);
  setReference(REFERENCE + ' CHANGED');
  const changed = (await send(OPENAI, 'SYNTHETIC SYSTEM')).prompt_cache_key;
  assert.notEqual(changed, first);
  const withoutSystem = (await send(OPENAI, undefined)).prompt_cache_key;
  assert.match(withoutSystem, /^[0-9a-f]{32}$/);
  assert.notEqual(withoutSystem, changed);
  setReference(undefined);
  assert.equal((await send(OPENAI, undefined)).prompt_cache_key, undefined, 'no prefix, no key');
  assert.doesNotMatch(first + changed + withoutSystem, new RegExp(REFERENCE));
});

test('stream_options only on official openai/deepseek streaming; the usage-only last chunk keeps status and text', async () => {
  setReference(undefined);
  for (const [target, stream, expected] of [
    [OPENAI, true, true], [{ provider: 'deepseek', protocol: 'chat-completions', model: 'deepseek-v4-flash' }, true, true],
    [OPENAI, false, false], [{ provider: 'groq', protocol: 'chat-completions', model: 'llama-3.3-70b-versatile' }, true, false],
    [{ provider: 'gateway', gatewayId: 'gw-chat', protocol: 'chat-completions', model: 'gpt-4o' }, true, false],
  ]) {
    const body = await send(target, 'SYNTHETIC SYSTEM', stream);
    assert.deepEqual(body.stream_options, expected ? { include_usage: true } : undefined, `${target.provider} stream=${stream}`);
  }
  const events = await drain(generateOnce({ protocol: 'chat-completions', purpose: 'answer', model: 'gpt-4o', contents: 'Q', maxOutputTokens: 64,
    dataScopes: [], stream: true, providerOptions: { stream_options: { include_usage: true } } }, { beforeSend() {}, client: chatClient }));
  assert.deepEqual(events.filter(event => event.type === 'delta').map(event => event.text), ['ANSWER']);
  assert.equal(events.at(-1).status, 'completed');
  assert.equal(events.at(-1).finishReason, 'stop');
  assert.deepEqual(normalizeCacheUsage(events.at(-1).usage), { inputTokens: 100, cacheReadTokens: 64 });
});

test('normalizeCacheUsage maps each provider shape and rejects unknown ones', () => {
  assert.deepEqual(normalizeCacheUsage({ input_tokens: 12, cache_read_input_tokens: 900, cache_creation_input_tokens: 30, output_tokens: 3 }),
    { inputTokens: 942, cacheReadTokens: 900, cacheWriteTokens: 30 }, 'Claude messages');
  assert.deepEqual(normalizeCacheUsage({ prompt_tokens: 100, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 64 } }),
    { inputTokens: 100, cacheReadTokens: 64 }, 'OpenAI chat-completions');
  assert.deepEqual(normalizeCacheUsage({ input_tokens: 80, output_tokens: 5, input_tokens_details: { cached_tokens: 32 } }),
    { inputTokens: 80, cacheReadTokens: 32 }, 'OpenAI responses');
  assert.deepEqual(normalizeCacheUsage({ prompt_tokens: 999, prompt_cache_hit_tokens: 70, prompt_cache_miss_tokens: 30, completion_tokens: 4 }),
    { inputTokens: 100, cacheReadTokens: 70 }, 'DeepSeek: hit + miss, not prompt_tokens');
  assert.deepEqual(normalizeCacheUsage({ promptTokenCount: 50, cachedContentTokenCount: 40, candidatesTokenCount: 2 }),
    { inputTokens: 50, cacheReadTokens: 40 }, 'Gemini usageMetadata');
  assert.deepEqual(normalizeCacheUsage({ usageMetadata: { promptTokenCount: 50 } }), { inputTokens: 50 }, 'Gemini response wrapper');
  for (const unknown of [undefined, null, 'x', 7, {}, { total_tokens: 2 }, { output_tokens: 3 }]) assert.equal(normalizeCacheUsage(unknown), undefined);
  assert.equal(formatCacheUsage('claude', 'claude-sonnet-4-6', { inputTokens: 942, cacheReadTokens: 900, cacheWriteTokens: 30 }),
    '[LLMUsage] provider=claude model=claude-sonnet-4-6 input=942 cacheRead=900 cacheWrite=30');
});

test('each send logs one usage line with provider, model and numbers only', async () => {
  setReference(REFERENCE);
  const lines = [];
  const original = console.log;
  console.log = (...args) => { lines.push(args.map(String).join(' ')); };
  try { await send(CLAUDE, LONG_SYSTEM); await send(OPENAI, 'SYNTHETIC SYSTEM'); }
  finally { console.log = original; }
  const usage = lines.filter(line => line.startsWith('[LLMUsage]'));
  assert.deepEqual(usage, [
    '[LLMUsage] provider=claude model=claude-sonnet-4-6 input=912 cacheRead=900 cacheWrite=0',
    '[LLMUsage] provider=openai model=gpt-4o input=100 cacheRead=64',
  ]);
  assert.doesNotMatch(lines.join('\n'), new RegExp(`${REFERENCE}|SYNTHETIC SYSTEM|SYNTHETIC QUESTION|prompt_cache_key`));
});
