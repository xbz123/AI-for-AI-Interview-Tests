// A speech-to-text provider that replays one channel of a practice script.
// It implements the same ManagedSttProvider surface as the real providers, so MeetingSttSession's
// ledger, close-out, freeze and dictation scope run unchanged; only the data source is simulated.
// Audio written to it is ignored.

import { EventEmitter } from 'node:events';
import type { ManagedSttProvider, SttChannel, SttSeal } from '../audio/MeetingSttSession';
import { expandTurn, type Scenario, type ScriptEvent, type ScriptTurn } from './scenario';

/** Script time: milliseconds of playback, running only while a practice has its channels started. */
export class PracticeClock {
  private elapsed = 0;
  private startedAt: number | undefined;
  now(): number { return this.elapsed + (this.startedAt === undefined ? 0 : Date.now() - this.startedAt); }
  get running(): boolean { return this.startedAt !== undefined; }
  resume(): void { this.startedAt ??= Date.now(); }
  pause(): void {
    if (this.startedAt === undefined) return;
    this.elapsed += Date.now() - this.startedAt;
    this.startedAt = undefined;
  }
}

interface Step { turn: ScriptTurn; event: ScriptEvent }

export class ScriptedSttProvider extends EventEmitter implements ManagedSttProvider {
  private readonly steps: Step[];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private next = 0;
  /** Turn with an interim shown and no final yet, with the last text shown for it. */
  private open: { turn: ScriptTurn; text: string } | undefined;
  private waiting: Array<(outcome: 'complete' | 'unknown') => void> = [];

  constructor(readonly channel: SttChannel, scenario: Scenario, private readonly clock: PracticeClock) {
    super();
    this.steps = scenario.turns.filter(turn => turn.channel === channel)
      .flatMap(turn => expandTurn(turn).map(event => ({ turn, event })))
      .sort((a, b) => a.event.at - b.event.at);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const now = this.clock.now();
    // Resuming in the middle of a line: show what had been said so far, then carry on.
    const passed = this.steps.filter(step => step.event.at <= now);
    this.next = passed.length;
    const last = passed.at(-1);
    if (last && !last.event.final) this.emitStep(last);
    this.arm();
  }

  stop(): void {
    this.running = false;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.release('unknown');
  }

  /** The user ended the meeting: whatever line is still being spoken is flushed as a final, as a real service does. */
  finalize(): void {
    if (!this.open) return;
    const { turn, text } = this.open;
    this.emitStep({ turn, event: { at: this.clock.now(), text, final: true } });
  }

  markEnding(): void { /* nothing is uploaded, so there is no tail to track */ }
  clearEnding(): void { /* see markEnding */ }
  write(): void { /* the script ignores audio */ }
  setSampleRate(): void { /* the script ignores audio */ }
  setAudioChannelCount(): void { /* the script ignores audio */ }
  notifySpeechEnded(): void { /* the script decides when a line ends */ }

  /**
   * A flush for a manual action. Nothing is pending when no line is being spoken; otherwise the
   * seal completes when that line's final arrives.
   */
  seal(): SttSeal {
    if (!this.running || !this.open) return { scopes: [], pending: false, done: Promise.resolve('no-pending') };
    return { scopes: [], pending: true, done: new Promise(resolve => this.waiting.push(outcome => resolve(outcome))) };
  }

  private arm(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const step = this.steps[this.next];
    if (!this.running || !step) return;
    this.timer = setTimeout(() => this.fire(), Math.max(0, step.event.at - this.clock.now()));
    this.timer.unref?.();
  }

  private fire(): void {
    this.timer = undefined;
    if (!this.running) return;
    const now = this.clock.now();
    // Every step that is due goes out in order; a timer that fires late never skips one.
    while (this.running && this.steps[this.next] && this.steps[this.next].event.at <= now) this.emitStep(this.steps[this.next++]);
    this.arm();
  }

  private emitStep({ turn, event }: Step): void {
    this.open = event.final ? undefined : { turn, text: event.text };
    this.emit('transcript', { text: event.text, isFinal: event.final, segmentId: turn.id });
    if (event.final) this.release('complete');
  }

  private release(outcome: 'complete' | 'unknown'): void {
    const waiting = this.waiting;
    this.waiting = [];
    for (const resolve of waiting) resolve(outcome);
  }
}
