import type { LLMHelper } from '../LLMHelper';
import type { TranscriptView } from '../SessionTracker';
import { ManualAnswerConfigurationError } from '../direct-assist/errors';

export function isPendingAnswerSentinel(text: string): boolean {
  const normalized = text.trim().toLowerCase().replace(/[.!?]+$/g, '');
  return ['nothing actionable right now', 'nothing to capture right now'].some(sentinel => sentinel.startsWith(normalized));
}

/** A whole turn of short acknowledgements, which asks nothing. */
export const ACKNOWLEDGEMENT = /^(?:(?:ok|okay|yeah|yes|yep|right|sure|thanks|thank you|great|good|got it|i see|hmm|um|uh|alright|all right|cool|perfect|nice|makes sense|mm-?hmm|uh-?huh|thanks a lot|嗯|啊|哦|噢|呃|好|好的|好吧|对|对的|是的|行|可以|谢谢你?|没事|没问题|不错|明白了?|知道了|了解了?)(?![a-z])[\s,.!?，。！？、…]*)+$/i;

const SENTENCE_END = /[。！？!?；;…]+|(?<!\b(?:e\.g|i\.e|vs))\.+(?=\s|$)/gi;
const sentenceEnds = (text: string): number[] => [...text.matchAll(SENTENCE_END)].map(end => end.index! + end[0].length);
/** Text without what a final may change around the same words; digits and symbols such as C++ stay. */
const comparable = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[\s!?;。、…"'“”‘’]|[,.:](?!\d)/g, '');

/**
 * What `text` holds beyond the words heard before: nothing, the sentences that follow them, or all
 * of it once any heard word changed. A sentence that went on after it was heard is kept whole.
 * `tail` is what was heard and is no longer in this text. A text cut where the heard words had no
 * sentence end counts as heard only when `next` goes on with the rest of them.
 */
function unheard(text: string, heard: string | undefined, next = ''): { fresh: string; tail?: string } {
  if (!heard) return { fresh: text };
  const known = new Map([...sentenceEnds(heard), heard.length].map(end => [comparable(heard.slice(0, end)), end]));
  const whole = known.get(comparable(text));
  if (whole !== undefined) return { fresh: '', tail: heard.slice(whole).trim() };
  const said = comparable(text), rest = comparable(heard).startsWith(said) ? comparable(heard).slice(said.length) : '';
  const following = comparable(next);
  if (rest && following && (following.startsWith(rest) || rest.startsWith(following))) {
    let end = 0;
    while (comparable(heard.slice(0, end)).length < said.length) end++;
    return { fresh: '', tail: heard.slice(end).replace(/^[\s,.:;!?，。：；！？、…]+/, '').trim() };
  }
  const cut = sentenceEnds(text).findLast(end => known.has(comparable(text.slice(0, end)))) ?? 0;
  return { fresh: text.slice(cut).trim() };
}

export interface SpokenItem { role: string; text: string; timestamp: number; segmentId?: string }
/** Interviewer words by segment, as a successful What to Answer read them. */
export type HeardSpeech = ReadonlyMap<string, string>;
export const heardKey = (item: SpokenItem): string => item.segmentId ?? `at:${item.timestamp}`;

/**
 * What to Answer's explicit question: the interviewer's last few turns (an unfinished one included),
 * oldest first, without the words an earlier answer already read, and the background without the
 * question. Only words that are certainly the same are left out; the model judges the rest.
 * `repeated` tells that nothing new was asked: the question is then the one asked before.
 * `lines` is the interviewer's whole meeting: a heard line too old for `items` may have passed its end on to them.
 */
export function latestInterviewerQuestion<T extends SpokenItem>(items: readonly T[], heard: HeardSpeech = new Map(), heardBefore: HeardSpeech = new Map(),
  lines: readonly SpokenItem[] = [], turns = 4, maxChars = 8192): { question?: string; background: T[]; repeated: boolean } {
  const spoken = items.filter(item => item.role === 'interviewer' && item.text.trim());
  const shown = new Set(spoken.map(heardKey));
  const earlier = lines.filter(line => spoken.length && line.timestamp <= spoken[0].timestamp && !shown.has(heardKey(line)))
    .sort((a, b) => a.timestamp - b.timestamp);
  const asked = (known: HeardSpeech): Map<T, string> => {
    // A provider may move the end of a heard segment to the next one: those words were heard too.
    let tail: string | undefined;
    const parts = [...earlier, ...spoken].map((item, i, chain) => {
      const part = unheard(item.text.trim(), known.get(heardKey(item)) ?? tail, chain[i + 1]?.text);
      tail = part.tail;
      return part.fresh;
    }).slice(earlier.length);
    // Words cut off by a pause go on in the next segment, so they are asked with it.
    for (let i = parts.length - 1; i > 0; i--) {
      if (parts[i] && !parts[i - 1] && !/[。！？!?；;….]\s*$/.test(spoken[i - 1].text)) parts[i - 1] = spoken[i - 1].text.trim();
    }
    return new Map(spoken.flatMap((item, i) => parts[i] ? [[item, parts[i]] as const] : []));
  };
  const isAsked = (parts: Map<T, string>) => [...parts.values()].some(text => !ACKNOWLEDGEMENT.test(text));

  const nothing: HeardSpeech = new Map();
  const known = [heard, heardBefore].find(speech => isAsked(asked(speech))) ?? nothing;
  const repeated = heard.size > 0 && known !== heard;
  // Acknowledgements do not count as turns, or a few of them would push the question out.
  const parts = [...asked(known)], real = parts.filter(([, text]) => !ACKNOWLEDGEMENT.test(text));
  const kept = new Map(real.length ? parts.slice(parts.indexOf(real.at(-turns) ?? real[0])) : parts.slice(-turns));
  let question = [...kept.values()].join('\n').slice(-maxChars);
  // The cut may land inside a surrogate pair; drop the orphaned low half it leaves.
  if (/^[\uDC00-\uDFFF]/.test(question)) question = question.slice(1);
  question = question.trim();
  const background = items.flatMap(item => {
    const part = kept.get(item);
    if (part === undefined) return [item];
    const text = item.text.trim().slice(0, -part.length).trim();
    return text ? [{ ...item, text }] : [];
  });
  return { question: question || undefined, background, repeated };
}

/**
 * Prepare the existing WhatToAnswer -> streamChat -> GenerateRequest path, not another transport.
 * `freeze` waits for the action's speech and returns the view the answer reads.
 */
export async function prepareManualAnswer(helper: LLMHelper, freeze?: (signal: AbortSignal) => Promise<TranscriptView | void>): Promise<TranscriptView | void> {
  const task = helper.getCurrentGenerationTask();
  if (!task) throw new ManualAnswerConfigurationError();
  const selected = task.primary;
  if (!selected.target.model.trim() || !selected.client) throw new ManualAnswerConfigurationError();

  task.check();
  const view = await freeze?.(task.signal);
  // Cancellation while freezing must not fall through into a fresh generation.
  task.check();
  return view;
}
