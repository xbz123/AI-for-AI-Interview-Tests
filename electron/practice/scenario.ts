// Practice scripts: the data a demo replays (product.md "练习模式", architecture.md "练习模式的接入").
//
// A script is a standalone JSON file. ScenarioStore reads it, validates the format once at load
// and hands out an immutable result; nothing in this module writes. Built-in scripts live in
// assets/practice/. An unpackaged build may load one external file instead (devOverrides.ts rule).

import fs from 'fs';
import path from 'path';

export const SCRIPT_FORMAT = 'margin-practice-script/1';
export type PracticeLanguage = 'en' | 'zh-CN';
export const PRACTICE_LANGUAGES: readonly PracticeLanguage[] = ['en', 'zh-CN'];
export type ScriptChannel = 'interviewer' | 'user';
// 'screenshot' answers a question that carries an image; 'answer' answers a dictated question.
export const ANSWER_ACTIONS = ['what-to-say', 'clarify', 'recap', 'follow-up', 'follow-up-questions', 'code-hint', 'answer', 'screenshot'] as const;
export type AnswerAction = typeof ANSWER_ACTIONS[number];

export interface ScriptTurn {
  id: string;
  channel: ScriptChannel;
  /** Start of speech, milliseconds after the script starts. */
  at: number;
  durationMs: number;
  text: string;
  /** Interim texts shown before the final; need not be prefixes of the text (a later one revises an earlier one). */
  partials?: string[];
}
export interface ScriptAnswer {
  action: AnswerAction;
  /** Id of the interviewer turn this answer belongs to: the latest one started when the action runs. */
  after?: string;
  text: string;
  firstTokenMs: number;
  intervalMs: number;
  chunkChars: number;
  /** The first run of this answer stalls until the real first-token limit cancels it. */
  failure?: 'first-token-timeout';
}
export interface Scenario {
  format: typeof SCRIPT_FORMAT;
  language: PracticeLanguage;
  title: string;
  turns: ScriptTurn[];
  answers: ScriptAnswer[];
  /** Image shown instead of the screen in written-exam practice; a file name next to the script. */
  exam: { image: string };
}
export interface ScriptEvent { at: number; text: string; final: boolean }

export class ScenarioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScenarioError';
  }
}

const MAX_FILE_BYTES = 1_048_576;
const MAX_TURNS = 400;
const MAX_ANSWERS = 200;
const MAX_TEXT = 8_000;
const MAX_ANSWER_TEXT = 20_000;
const MAX_END_MS = 60 * 60_000;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.(?:png|jpg|jpeg)$/;
const TOP_KEYS = ['format', 'language', 'title', 'turns', 'answers', 'exam'];
const TURN_KEYS = ['id', 'channel', 'at', 'durationMs', 'text', 'partials'];
const ANSWER_KEYS = ['action', 'after', 'text', 'firstTokenMs', 'intervalMs', 'chunkChars', 'failure'];

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const hasCjk = (text: string) => /[㐀-鿿]/.test(text);

function integer(value: unknown, where: string, min: number, max: number, fallback?: number): number {
  if (value === undefined && fallback !== undefined) return fallback;
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw new ScenarioError(`${where} must be a whole number from ${min} to ${max}`);
  }
  return value as number;
}
function text(value: unknown, where: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new ScenarioError(`${where} must be a non-empty string`);
  if (value.length > max) throw new ScenarioError(`${where} is longer than ${max} characters`);
  return value;
}
function onlyKeys(value: Record<string, unknown>, allowed: string[], where: string): void {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new ScenarioError(`${where} has an unknown field "${key}"`);
}

/** Speaking time of a line that gives no duration. */
export function defaultDuration(value: string): number {
  return Math.max(1200, value.length * (hasCjk(value) ? 230 : 70));
}

/** Parses and validates one script; throws ScenarioError naming the first problem. */
export function parseScenario(source: string, name = 'script'): Scenario {
  if (Buffer.byteLength(source, 'utf8') > MAX_FILE_BYTES) throw new ScenarioError(`${name}: the file is larger than 1 MB`);
  let raw: unknown;
  try { raw = JSON.parse(source); } catch (error) { throw new ScenarioError(`${name}: not valid JSON (${(error as Error).message})`); }
  try { return validate(raw); } catch (error) {
    if (error instanceof ScenarioError) throw new ScenarioError(`${name}: ${error.message}`);
    throw error;
  }
}

function validate(raw: unknown): Scenario {
  if (!isRecord(raw)) throw new ScenarioError('the script must be a JSON object');
  onlyKeys(raw, TOP_KEYS, 'the script');
  if (raw.format !== SCRIPT_FORMAT) throw new ScenarioError(`format must be "${SCRIPT_FORMAT}"`);
  if (!PRACTICE_LANGUAGES.includes(raw.language as PracticeLanguage)) throw new ScenarioError('language must be "en" or "zh-CN"');
  const title = text(raw.title, 'title', 120);
  if (!Array.isArray(raw.turns) || raw.turns.length === 0 || raw.turns.length > MAX_TURNS) throw new ScenarioError(`turns must hold 1 to ${MAX_TURNS} entries`);
  const ids = new Set<string>();
  const turns = raw.turns.map((entry, index): ScriptTurn => {
    const where = `turns[${index}]`;
    if (!isRecord(entry)) throw new ScenarioError(`${where} must be an object`);
    onlyKeys(entry, TURN_KEYS, where);
    if (typeof entry.id !== 'string' || !ID.test(entry.id)) throw new ScenarioError(`${where}.id must be lowercase letters, digits and hyphens`);
    if (ids.has(entry.id)) throw new ScenarioError(`${where}.id "${entry.id}" is used twice`);
    ids.add(entry.id);
    if (entry.channel !== 'interviewer' && entry.channel !== 'user') throw new ScenarioError(`${where}.channel must be "interviewer" or "user"`);
    const line = text(entry.text, `${where}.text`, MAX_TEXT);
    let partials: string[] | undefined;
    if (entry.partials !== undefined) {
      if (!Array.isArray(entry.partials) || entry.partials.length > 64) throw new ScenarioError(`${where}.partials must hold at most 64 strings`);
      partials = entry.partials.map((partial, at) => text(partial, `${where}.partials[${at}]`, MAX_TEXT));
    }
    return { id: entry.id, channel: entry.channel, at: integer(entry.at, `${where}.at`, 0, MAX_END_MS),
      durationMs: integer(entry.durationMs, `${where}.durationMs`, 200, 10 * 60_000, defaultDuration(line)), text: line, ...(partials ? { partials } : {}) };
  });
  for (const channel of ['interviewer', 'user'] as const) {
    let end = 0;
    for (const turn of turns.filter(item => item.channel === channel).sort((a, b) => a.at - b.at)) {
      if (turn.at < end) throw new ScenarioError(`turn "${turn.id}" starts before the previous ${channel} turn has ended`);
      end = turn.at + turn.durationMs;
      if (end > MAX_END_MS) throw new ScenarioError(`turn "${turn.id}" ends after one hour`);
    }
  }
  if (!turns.some(turn => turn.channel === 'interviewer')) throw new ScenarioError('the script needs at least one interviewer turn');
  if (!Array.isArray(raw.answers) || raw.answers.length > MAX_ANSWERS) throw new ScenarioError(`answers must be a list of at most ${MAX_ANSWERS} entries`);
  const seen = new Set<string>();
  const answers = raw.answers.map((entry, index): ScriptAnswer => {
    const where = `answers[${index}]`;
    if (!isRecord(entry)) throw new ScenarioError(`${where} must be an object`);
    onlyKeys(entry, ANSWER_KEYS, where);
    if (!ANSWER_ACTIONS.includes(entry.action as AnswerAction)) throw new ScenarioError(`${where}.action must be one of ${ANSWER_ACTIONS.join(', ')}`);
    const action = entry.action as AnswerAction;
    let after: string | undefined;
    if (entry.after !== undefined) {
      const turn = turns.find(item => item.id === entry.after);
      if (!turn || turn.channel !== 'interviewer') throw new ScenarioError(`${where}.after must name an interviewer turn`);
      after = turn.id;
    }
    const key = `${action}:${after ?? ''}`;
    if (seen.has(key)) throw new ScenarioError(`${where} repeats action "${action}"${after ? ` after "${after}"` : ''}`);
    seen.add(key);
    if (entry.failure !== undefined && entry.failure !== 'first-token-timeout') throw new ScenarioError(`${where}.failure must be "first-token-timeout"`);
    // Only interview actions have a first-token limit; a written answer would never reach one.
    if (entry.failure && action === 'screenshot') throw new ScenarioError(`${where}: a screenshot answer cannot fail on the first-token limit`);
    return { action, ...(after ? { after } : {}), text: text(entry.text, `${where}.text`, MAX_ANSWER_TEXT),
      firstTokenMs: integer(entry.firstTokenMs, `${where}.firstTokenMs`, 0, 120_000, 600),
      intervalMs: integer(entry.intervalMs, `${where}.intervalMs`, 1, 2_000, 35),
      chunkChars: integer(entry.chunkChars, `${where}.chunkChars`, 1, 200, 6),
      ...(entry.failure ? { failure: entry.failure as 'first-token-timeout' } : {}) };
  });
  if (!isRecord(raw.exam)) throw new ScenarioError('exam must be an object with an image');
  onlyKeys(raw.exam, ['image'], 'exam');
  if (typeof raw.exam.image !== 'string' || !IMAGE_NAME.test(raw.exam.image)) throw new ScenarioError('exam.image must be a png or jpg file name next to the script');
  return { format: SCRIPT_FORMAT, language: raw.language as PracticeLanguage, title, turns, answers, exam: { image: raw.exam.image } };
}

/** The timeline of one turn: interim texts, then the final at the end of the speech. */
export function expandTurn(turn: ScriptTurn): ScriptEvent[] {
  const end = turn.at + turn.durationMs;
  if (turn.partials?.length) {
    const count = turn.partials.length;
    return [...turn.partials.map((partial, index) => ({ at: turn.at + Math.round(turn.durationMs * index / (count + 1)), text: partial, final: false })),
      { at: end, text: turn.text, final: true }];
  }
  // No partials given: grow the line word by word (character groups for Chinese), about every 700 ms.
  const cjk = hasCjk(turn.text);
  const units = cjk ? Array.from(turn.text) : turn.text.split(/\s+/).filter(Boolean);
  const steps = Math.max(1, Math.min(24, Math.round(turn.durationMs / 700), units.length));
  const events: ScriptEvent[] = [];
  for (let step = 0; step < steps; step++) {
    const taken = Math.max(1, Math.ceil(units.length * (step + 1) / steps));
    events.push({ at: turn.at + Math.round(turn.durationMs * step / steps), text: units.slice(0, taken).join(cjk ? '' : ' '), final: false });
  }
  events.push({ at: end, text: turn.text, final: true });
  return events;
}

/** The latest interviewer turn that has started by `position`, if any. */
export function currentInterviewerTurn(scenario: Scenario, position: number): ScriptTurn | undefined {
  let found: ScriptTurn | undefined;
  for (const turn of scenario.turns) {
    if (turn.channel === 'interviewer' && turn.at <= position && (!found || turn.at > found.at)) found = turn;
  }
  return found;
}

export interface ScenarioPaths {
  /** Directory holding assets/practice for this run (resources for a packaged app, the app root otherwise). */
  assetsDir: string;
  /** An external script, honoured only when the caller already established it is allowed (unpackaged). */
  devScript?: string;
}
export interface LoadedScenario { scenario: Scenario; imagePath: string }

/** Read-only access to the built-in scripts, and in a development build one external file. */
export class ScenarioStore {
  private readonly cache = new Map<string, LoadedScenario>();
  constructor(private readonly paths: ScenarioPaths) {}

  get(language: PracticeLanguage): LoadedScenario {
    const file = this.paths.devScript ?? path.join(this.paths.assetsDir, 'practice', `interview.${language}.json`);
    const cached = this.cache.get(file);
    if (cached) return cached;
    let source: string;
    try {
      const size = fs.statSync(file).size;
      if (size > MAX_FILE_BYTES) throw new ScenarioError(`${path.basename(file)}: the file is larger than 1 MB`);
      source = fs.readFileSync(file, 'utf8');
    } catch (error) {
      if (error instanceof ScenarioError) throw error;
      throw new ScenarioError(`${path.basename(file)}: the practice script cannot be read`);
    }
    const scenario = parseScenario(source, path.basename(file));
    // The image sits next to its script; validate() already refused any path separator in the name.
    const imagePath = path.join(path.dirname(file), scenario.exam.image);
    let isFile = false;
    try { isFile = fs.statSync(imagePath).isFile(); } catch { /* reported below */ }
    if (!isFile) throw new ScenarioError(`${path.basename(file)}: the exam image "${scenario.exam.image}" is missing`);
    const loaded = Object.freeze({ scenario: Object.freeze(scenario) as Scenario, imagePath });
    this.cache.set(file, loaded);
    return loaded;
  }
}
