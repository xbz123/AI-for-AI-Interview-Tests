// The interviewer's voice in a rehearsal (product.md 练习模式, 彩排): a system voice that runs on this
// computer (localService) and speaks the UI language, so synthesis never touches the network.
import type { UiLanguage } from '../types/uiLanguage';

export interface VoiceLike { lang: string; localService: boolean; default?: boolean }

const PRIMARY: Record<UiLanguage, string> = { en: 'en', 'zh-CN': 'zh' };
const PREFERRED: Record<UiLanguage, string> = { en: 'en-us', 'zh-CN': 'zh-cn' };
const normalize = (lang: string) => lang.replace('_', '-').toLowerCase();

/** The best local voice for the language, or null when the system has none. */
export function pickLocalVoice<T extends VoiceLike>(voices: readonly T[], language: UiLanguage): T | null {
  const rank = (voice: T) => (normalize(voice.lang) === PREFERRED[language] ? 0 : voice.default ? 1 : 2);
  const fits = voices.filter(voice => voice.localService === true && normalize(voice.lang).split('-')[0] === PRIMARY[language]);
  return fits.reduce<T | null>((best, voice) => (!best || rank(voice) < rank(best) ? voice : best), null);
}

/** Voice lists load asynchronously in Chromium: wait briefly for them when the first read is empty. */
export async function loadVoices(synth: Pick<SpeechSynthesis, 'getVoices' | 'addEventListener' | 'removeEventListener'>, timeoutMs = 2000): Promise<SpeechSynthesisVoice[]> {
  const first = synth.getVoices();
  if (first.length) return first;
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); synth.removeEventListener('voiceschanged', done); resolve(synth.getVoices()); };
    const timer = setTimeout(done, timeoutMs);
    synth.addEventListener('voiceschanged', done);
  });
}
