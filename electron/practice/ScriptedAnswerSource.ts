// The in-process model of a demo: it streams the answers a practice script wrote.
// generateOnce serves it as one more protocol, so the generation task around it (first-token
// limit, total limit, cancel, retry with the original input) is the real code. It is built by a
// PracticeSession and only that session's LLMHelper snapshot can point at it; no setting, model
// list or saved selection can name it, and it never touches the network.

import type { GenerateEvent, GenerateRequest } from '../llm/generateContract';
import { currentInterviewerTurn, type AnswerAction, type PracticeLanguage, type Scenario, type ScriptAnswer } from './scenario';

export const UNCOVERED_TEXT: Record<PracticeLanguage, string> = {
  'zh-CN': '演示只有预写回答，彩排可以体验真实回答',
  en: 'The demo only has pre-written answers. Rehearsal lets you try real answers.',
};
const ENTRY_ACTIONS: Record<string, AnswerAction> = {
  'what-to-say': 'what-to-say', clarify: 'clarify', recap: 'recap', 'follow-up': 'follow-up',
  'follow-up-questions': 'follow-up-questions', 'code-hint': 'code-hint', answer: 'answer',
};

function hasImage(request: GenerateRequest): boolean {
  const contents = typeof request.contents === 'string' ? [] : request.contents;
  return contents.some(item => 'inlineData' in item || ('parts' in item && item.parts.some(part => 'inlineData' in part)));
}

/** What the source needs to know of the generation it serves (a GenerationTask has all of it). */
export interface ScriptedTask { questionId?: string; requestId?: string; entryPoint?: string }

// A brand rather than instanceof: the check must hold for a source built in another module copy (tests load each module on its own).
const BRAND = Symbol.for('margin.practice.scripted-answer-source');
export const isScriptedAnswerSource = (value: unknown): value is ScriptedAnswerSource => !!value && typeof value === 'object' && (value as any)[BRAND] === true;

export class ScriptedAnswerSource {
  readonly [BRAND] = true;
  // Which script answer a question got, so a retry of the same question gets the same one.
  private readonly chosen = new Map<string, ScriptAnswer | null>();
  private readonly failed = new Set<ScriptAnswer>();

  /** `position` is the practice's script time, which decides the interviewer question an action answers. */
  constructor(private readonly scenario: Scenario, private readonly position: () => number) {}

  private select(questionId: string, entryPoint: string, image: boolean): ScriptAnswer | null {
    if (this.chosen.has(questionId)) return this.chosen.get(questionId)!;
    // A screenshot question is answered whatever sent it; typed text is never covered.
    const action: AnswerAction | undefined = ENTRY_ACTIONS[entryPoint] ?? (image ? 'screenshot' : undefined);
    let answer: ScriptAnswer | null = null;
    if (action) {
      const after = action === 'screenshot' || action === 'recap' ? undefined : currentInterviewerTurn(this.scenario, this.position())?.id;
      answer = this.scenario.answers.find(item => item.action === action && item.after === after)
        ?? this.scenario.answers.find(item => item.action === action && item.after === undefined) ?? null;
    }
    this.chosen.set(questionId, answer);
    while (this.chosen.size > 64) this.chosen.delete(this.chosen.keys().next().value!);
    return answer;
  }

  /** One scripted send. Mirrors the finish statuses of a real protocol, including `cancelled` on abort. */
  async *generate(request: GenerateRequest, task?: ScriptedTask): AsyncGenerator<GenerateEvent> {
    const signal = request.signal;
    const answer = this.select(task?.questionId ?? task?.requestId ?? 'unbound', task?.entryPoint ?? 'internal', hasImage(request));
    const cancelled: GenerateEvent = { type: 'finish', status: 'cancelled' };
    if (signal?.aborted) { yield cancelled; return; }
    if (answer?.failure && !this.failed.has(answer)) {
      // Never answers: the real first-token limit ends this send. The retry then finds the answer.
      this.failed.add(answer);
      await sleep(Number.POSITIVE_INFINITY, signal);
      yield cancelled;
      return;
    }
    const body = answer?.text ?? UNCOVERED_TEXT[this.scenario.language];
    const first = answer?.firstTokenMs ?? 200, gap = answer?.intervalMs ?? 20, size = answer?.chunkChars ?? 8;
    if (!(await sleep(first, signal))) { yield cancelled; return; }
    const chars = Array.from(body);
    for (let at = 0; at < chars.length; at += size) {
      if (at > 0 && !(await sleep(gap, signal))) { yield cancelled; return; }
      yield { type: 'delta', text: chars.slice(at, at + size).join('') };
    }
    yield { type: 'finish', status: 'completed', finishReason: 'stop' };
  }
}

/** Resolves true after `ms`, or false as soon as the signal aborts. An infinite wait only ends by abort. */
function sleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise(resolve => {
    if (signal?.aborted) { resolve(false); return; }
    const done = (value: boolean) => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); resolve(value); };
    const onAbort = () => done(false);
    const timer = Number.isFinite(ms) ? setTimeout(() => done(true), ms) : undefined;
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
