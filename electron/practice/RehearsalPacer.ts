// Pacing of a rehearsal's interviewer (product.md 练习模式, 彩排). The one place that decides when the
// next interviewer line is spoken and when the user is told something; it only reacts to events
// (a line finished speaking, a transcript arrived) and to its timers, so it needs no clock of its own
// beyond setTimer and runs the same under test.
//
// Rules: the first line plays shortly after start. After a line ends, the next one plays once the
// candidate has spoken (a final transcript on the microphone channel after that line ended) and the
// microphone channel has then been quiet for QUIET_MS; only if the candidate never speaks does it
// play FALLBACK_MS after the line ended (once they have spoken, the fallback no longer applies, however
// long they keep answering). A microphone final within ECHO_GRACE_MS of the line's end is not
// counted: with speakers the microphone also hears the interviewer, and that text arrives late.
// After the last line a one-time "script finished" notice is shown.
// If the interviewer (system audio) channel has produced no transcript NO_AUDIO_HINT_MS after the
// first line ended, a one-time "no interviewer audio" notice is shown.
// Switching to the written exam (pause) stops every timer; if a line is being spoken it also cancels
// the speech at once, and switching back (resume) speaks that line again from its start, after which
// pacing continues as normal. With no line being spoken, resume just restarts the current phase's clock.
// Every speak gets a new playback number that the overlay echoes in its end report; only the report
// for the playback in progress ends the line, so the late end of a cancelled playback (the overlay
// reports it asynchronously) never ends the replay of the same line.

import type { RehearsalNotice } from '../../src/types/practice';

export const PACING = { firstLineDelayMs: 2500, quietMs: 4000, fallbackMs: 120_000, noAudioHintMs: 15_000, echoGraceMs: 3000 } as const;

export interface PacerLine { id: string; text: string; durationMs: number }
export interface PacerHost {
  speak(line: PacerLine, playback: number): void;
  cancelSpeech(): void;
  notice(notice: RehearsalNotice): void;
}
export type PacerTimer = (fn: () => void, ms: number) => () => void;

type Phase = 'idle' | 'speaking' | 'listening' | 'done' | 'stopped';
type TimerName = 'first' | 'speech' | 'quiet' | 'fallback' | 'hint' | 'echo';

const realTimer: PacerTimer = (fn, ms) => {
  const handle = setTimeout(fn, ms);
  handle.unref?.();
  return () => clearTimeout(handle);
};

export class RehearsalPacer {
  private phase: Phase = 'idle';
  private paused = false;
  private next = 0;
  private current: PacerLine | undefined;
  private playback = 0; // number of the speak in progress (phase 'speaking')
  private interrupted = false; // the current line was cancelled by a pause and is replayed on resume
  private ended = 0;
  private candidateSpoke = false;
  private interviewerHeard = false;
  private hinted = false;
  private echoWindow = false;
  private readonly timers = new Map<TimerName, () => void>();

  constructor(private readonly lines: readonly PacerLine[], private readonly host: PacerHost, private readonly timer: PacerTimer = realTimer) {}

  start(): void {
    if (this.phase !== 'idle') return;
    this.arm();
  }

  /** The overlay finished speaking (or failed to speak, or was cancelled during) the given playback of a line. */
  lineEnded(id: string, playback: number): void {
    if (this.phase !== 'speaking' || this.interrupted || this.current?.id !== id || playback !== this.playback) return;
    this.clear('speech');
    this.ended++;
    this.current = undefined;
    if (this.ended === 1 && !this.interviewerHeard) this.armHint();
    if (this.next >= this.lines.length) {
      this.phase = 'done';
      this.clearPlayback();
      this.host.notice('script-finished');
      return;
    }
    this.phase = 'listening';
    this.candidateSpoke = false;
    this.echoWindow = true;
    this.set('echo', PACING.echoGraceMs, () => { this.echoWindow = false; });
    this.arm();
  }

  /** Any transcript text, interim or final, on one of the two channels. */
  transcript(channel: 'interviewer' | 'user', final: boolean): void {
    if (this.phase === 'stopped') return;
    if (channel === 'interviewer') {
      this.interviewerHeard = true;
      this.clear('hint');
      return;
    }
    if (this.phase !== 'listening') return;
    if (final && !this.echoWindow && !this.candidateSpoke) {
      this.candidateSpoke = true;
      // The 120 s fallback is only for a candidate who never speaks; from here on, quiet decides.
      this.clear('fallback');
    }
    if (this.candidateSpoke) this.set('quiet', PACING.quietMs, () => this.playNext());
  }

  /** The meeting switched to the written exam: nobody speaks to the interviewer there. */
  pause(): void {
    if (this.phase === 'stopped') return;
    this.paused = true;
    this.clearAll();
    if (this.phase === 'speaking' && !this.interrupted) {
      this.interrupted = true;
      this.host.cancelSpeech();
    }
  }

  resume(): void {
    if (!this.paused || this.phase === 'stopped') return;
    this.paused = false;
    this.echoWindow = false;
    if (this.interrupted && this.current) {
      this.interrupted = false;
      this.speak(this.current);
    } else this.arm();
    if (this.ended > 0 && !this.interviewerHeard && !this.hinted) this.armHint();
  }

  stop(): void {
    if (this.phase === 'stopped') return;
    this.phase = 'stopped';
    this.clearAll();
    this.host.cancelSpeech();
  }

  /** Starts the timers the current phase needs; each phase's deadline restarts from here. */
  private arm(): void {
    if (this.paused) return;
    if (this.phase === 'idle') this.set('first', PACING.firstLineDelayMs, () => this.playNext());
    else if (this.phase === 'speaking' && this.current) this.armSpeech(this.current);
    else if (this.phase === 'listening') {
      if (this.candidateSpoke) this.set('quiet', PACING.quietMs, () => this.playNext());
      else this.set('fallback', PACING.fallbackMs, () => this.playNext());
    }
  }

  private armHint(): void {
    this.set('hint', PACING.noAudioHintMs, () => {
      if (this.interviewerHeard || this.hinted) return;
      this.hinted = true;
      this.host.notice('no-interviewer-audio');
    });
  }

  private armSpeech(line: PacerLine): void {
    // A synthesizer that never reports the end would stall the rehearsal; treat the line as ended after a generous time.
    const playback = this.playback;
    this.set('speech', line.durationMs * 2 + 15_000, () => this.lineEnded(line.id, playback));
  }

  private playNext(): void {
    if (this.paused || (this.phase !== 'idle' && this.phase !== 'listening')) return;
    const line = this.lines[this.next++];
    this.clearPlayback();
    if (!line) return;
    this.phase = 'speaking';
    this.current = line;
    this.speak(line);
  }

  private speak(line: PacerLine): void {
    this.playback++;
    this.armSpeech(line);
    this.host.speak(line, this.playback);
  }

  private set(name: TimerName, ms: number, fn: () => void): void {
    if (this.paused) return;
    this.clear(name);
    this.timers.set(name, this.timer(() => { this.timers.delete(name); fn(); }, ms));
  }
  private clear(name: TimerName): void { this.timers.get(name)?.(); this.timers.delete(name); }
  private clearPlayback(): void { for (const name of ['first', 'speech', 'quiet', 'fallback'] as const) this.clear(name); }
  private clearAll(): void { for (const name of [...this.timers.keys()]) this.clear(name); }
}
