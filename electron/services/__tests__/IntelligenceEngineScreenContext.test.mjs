import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const { GenerationTask } = createRequire(import.meta.url)('../../../dist-electron/electron/llm/generateTask.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function loadIntelligenceEngine() {
  const enginePath = path.resolve(__dirname, '../../../dist-electron/electron/IntelligenceEngine.js');
  return import(pathToFileURL(enginePath).href);
}

async function loadSessionTracker() {
  const sessionPath = path.resolve(__dirname, '../../../dist-electron/electron/SessionTracker.js');
  return import(pathToFileURL(sessionPath).href);
}

class StubLLMHelper {
  getCurrentGenerationTask() { return undefined; }
  async runGeneration(factory, _kind, _signal, task) { try { return await factory(); } finally { task?.close(); } }
  beginGenerationTask() { return new GenerationTask({ provider: 'synthetic', model: 'stub' }); }
  getTaskMetadata(task) { return { requestId: task.requestId, provider: task.actualTarget.provider, model: task.actualTarget.model, status: task.terminalStatus, attempts: task.sends, partial: task.hasText && task.terminalStatus !== 'completed' }; }
  runGenerationStream(factory) { return factory(); }
  getActiveModel() { return { provider: 'gemini', model: 'gemini-3-flash' }; }
  isStreamingSupported() { return true; }
  setNegotiationCoachingHandler(_fn) { }
  getGeminiClient() { return null; }
  getOpenAIClient() { return null; }
  getClaudeClient() { return null; }
  getGroqClient() { return null; }
  getSettingsManager() { return { get: () => null, set: () => {} }; }
}

async function makeEngine() {
  const { IntelligenceEngine } = await loadIntelligenceEngine();
  const { SessionTracker } = await loadSessionTracker();
  const session = new SessionTracker();
  const engine = new IntelligenceEngine(new StubLLMHelper(), session);
  return { engine, session };
}

// REF-10: the screen-context slot had no producer and was removed; the answer stream takes
// (transcript, temporal, imagePaths, currentQuestion).
test('runWhatShouldISay preserves imagePaths and sends no screen-context argument', async () => {
  const { engine, session } = await makeEngine();
  const calls = [];
  const imagePaths = ['/tmp/natively-test-screen.png'];

  session.addTranscript({
    speaker: 'interviewer',
    text: 'What should we do here?',
    timestamp: Date.now(),
    final: true,
  });

  engine.whatToAnswerLLM = {
    async *generateStream(...args) {
      const [cleanedTranscript, temporalContext, receivedImagePaths] = args;
      calls.push({ cleanedTranscript, temporalContext, receivedImagePaths, rest: args.slice(3) });
      yield 'Use the visible error message to explain the fix.';
    }
  };

  const answer = await engine.runWhatShouldISay(undefined, 0.8, imagePaths, {});

  assert.equal(answer, 'Use the visible error message to explain the fix.');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].receivedImagePaths, imagePaths);
  // After the images come only the question and what decides the answer language.
  assert.equal(calls[0].rest.length, 2);
  assert.equal(calls[0].rest[0], undefined);
  assert.deepEqual(Object.keys(calls[0].rest[1]), ['request', 'lastAnswer']);
});

test('runWhatShouldISay works without images', async () => {
  const { engine, session } = await makeEngine();
  let receivedImagePaths = 'unset';

  session.addTranscript({
    speaker: 'interviewer',
    text: 'What should I answer?',
    timestamp: Date.now(),
    final: true,
  });

  engine.whatToAnswerLLM = {
    async *generateStream(_cleanedTranscript, _temporalContext, imagePaths) {
      receivedImagePaths = imagePaths;
      yield 'Answer from transcript only.';
    }
  };

  const answer = await engine.runWhatShouldISay(undefined, 0.8, undefined, {});

  assert.equal(answer, 'Answer from transcript only.');
  assert.equal(receivedImagePaths, undefined);
});
