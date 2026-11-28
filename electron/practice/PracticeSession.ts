// One practice (architecture.md "练习模式的接入"): the script, its clock and the simulated data
// sources of a demo. AppState owns at most one and consults it for mutual exclusion with real
// meetings; everything else in a meeting (windows, IPC, close-out, generation limits, save) is the
// real code and never asks what kind of meeting it is running.

import type { PracticeKind } from '../../src/types/practice';
import type { SttChannel } from '../audio/MeetingSttSession';
import { ScriptedAnswerSource } from './ScriptedAnswerSource';
import { PracticeClock, ScriptedSttProvider } from './ScriptedSttProvider';
import type { LoadedScenario, Scenario } from './scenario';

export type { PracticeKind };

export class PracticeSession {
  readonly kind: PracticeKind = 'demo';
  readonly clock = new PracticeClock();
  readonly scenario: Scenario;
  /** The built-in problem picture that stands in for the screen. */
  readonly imagePath: string;
  readonly answers: ScriptedAnswerSource;

  constructor(loaded: LoadedScenario) {
    this.scenario = loaded.scenario;
    this.imagePath = loaded.imagePath;
    this.answers = new ScriptedAnswerSource(this.scenario, () => this.clock.now());
  }

  createStt(channel: SttChannel): ScriptedSttProvider {
    return new ScriptedSttProvider(channel, this.scenario, this.clock);
  }
}
