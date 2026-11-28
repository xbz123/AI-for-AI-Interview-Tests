// One practice (architecture.md "练习模式的接入"): its kind, the script and the simulated data
// sources. A demo replays the script on both channels and answers from it; a rehearsal simulates
// only the interviewer's voice and paces it with the RehearsalPacer. AppState owns at most one and
// consults it for mutual exclusion with real meetings; everything else in a meeting (windows, IPC,
// close-out, generation limits, save) is the real code and never asks what kind of meeting it is running.

import type { PracticeKind } from '../../src/types/practice';
import type { SttChannel } from '../audio/MeetingSttSession';
import { RehearsalPacer, type PacerHost } from './RehearsalPacer';
import { ScriptedAnswerSource } from './ScriptedAnswerSource';
import { PracticeClock, ScriptedSttProvider } from './ScriptedSttProvider';
import type { LoadedScenario, Scenario } from './scenario';

export type { PracticeKind };

export class PracticeSession {
  readonly clock = new PracticeClock();
  readonly scenario: Scenario;
  /** The built-in problem picture that stands in for the screen; a demo only. */
  readonly imagePath: string | null;
  /** Pre-written answers; a demo only. */
  readonly answers: ScriptedAnswerSource | null;
  /** Paces the interviewer's spoken lines; a rehearsal only. */
  readonly pacer: RehearsalPacer | null;

  constructor(loaded: LoadedScenario, readonly kind: PracticeKind = 'demo', host?: PacerHost) {
    this.scenario = loaded.scenario;
    if (kind === 'demo') {
      this.imagePath = loaded.imagePath;
      this.answers = new ScriptedAnswerSource(this.scenario, () => this.clock.now());
      this.pacer = null;
    } else {
      if (!host) throw new Error('A rehearsal needs a host to speak through');
      this.imagePath = null;
      this.answers = null;
      const lines = this.scenario.turns.filter(turn => turn.channel === 'interviewer').sort((a, b) => a.at - b.at);
      this.pacer = new RehearsalPacer(lines, host);
    }
  }

  /** True when the script stands in for the data sources (demo); false when the user's real services run (rehearsal). */
  get scripted(): boolean { return this.kind === 'demo'; }

  createStt(channel: SttChannel): ScriptedSttProvider {
    return new ScriptedSttProvider(channel, this.scenario, this.clock);
  }

  /** The practice ended: nothing more is spoken. */
  stop(): void { this.pacer?.stop(); }
}
