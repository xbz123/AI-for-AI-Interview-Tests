// Practice mode (product.md 练习模式): a scripted demo, or a rehearsal on the user's real services.
export type PracticeKind = 'demo' | 'rehearsal';

/** What main tells the overlay during a rehearsal: speak an interviewer line, stop speaking, or show a notice. */
export type RehearsalNotice = 'script-finished' | 'no-interviewer-audio';
export type RehearsalEvent =
  | { type: 'speak'; id: string; playback: number; text: string; language: 'en' | 'zh-CN' }
  | { type: 'cancel' }
  | { type: 'notice'; notice: RehearsalNotice };
