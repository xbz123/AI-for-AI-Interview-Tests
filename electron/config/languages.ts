
export type LanguageOption = {
    label: string;
    code: string; // Internal key (e.g. 'chinese')
    bcp47: string; // Standard BCP-47 tag (e.g. 'zh-CN')
    iso639: string; // For OpenAI, Groq (e.g. 'zh')
    group: string; // For UI grouping
    alternates?: string[];
};

/** The languages auto mode listens for: Chinese and English. */
export const AUTO_DETECT_ALTERNATES = ['zh-CN', 'en-US'];
/** ISO-639-1 hints sent to providers that accept a hint list (Soniox) in auto mode. */
export const AUTO_DETECT_HINTS = ['zh', 'en'];

export const ENGLISH_RECOGNITION_LANGUAGE = 'english-us';
export const DEFAULT_RECOGNITION_LANGUAGE = ENGLISH_RECOGNITION_LANGUAGE;

export const RECOGNITION_LANGUAGES: Record<string, LanguageOption> = {
    'auto': { label: 'Auto (Chinese & English)', code: 'auto', bcp47: 'auto', iso639: 'auto', group: 'Auto', alternates: AUTO_DETECT_ALTERNATES },
    // Keeps the old 'english-us' key so existing saved settings stay valid.
    'english-us': { label: 'English', code: 'english-us', bcp47: 'en-US', iso639: 'en', group: 'English' },
    'chinese': { label: 'Chinese', code: 'chinese', bcp47: 'zh-CN', iso639: 'zh', group: 'Chinese' },
};

export const AI_RESPONSE_LANGUAGES = [
    { label: 'Auto (Chinese & English)', code: 'auto' },
    { label: 'English', code: 'English' },
    { label: 'Chinese', code: 'Chinese' },
];

export function isRecognitionLanguage(value: unknown): value is string {
    return typeof value === 'string' && Object.hasOwn(RECOGNITION_LANGUAGES, value);
}

export function isAnswerLanguage(value: unknown): value is string {
    return typeof value === 'string' && AI_RESPONSE_LANGUAGES.some(option => option.code === value);
}

/**
 * Maps a saved recognition language to a supported key. Older builds offered five English
 * variants and eleven other languages: any English variant reads as English, anything else
 * unknown reads as auto. Nothing is written back; the saved value is only interpreted.
 */
export function normalizeRecognitionLanguage(value: unknown): string {
    if (value === undefined || value === null || value === '') return DEFAULT_RECOGNITION_LANGUAGE;
    if (isRecognitionLanguage(value)) return value;
    if (typeof value === 'string' && value.toLowerCase().startsWith('english')) return ENGLISH_RECOGNITION_LANGUAGE;
    return 'auto';
}

/** Maps a saved answer language to auto, English or Chinese; anything else reads as auto. */
export function normalizeAnswerLanguage(value: unknown): string {
    return isAnswerLanguage(value) ? value : 'auto';
}

/** Common English function, question and request words. Words that are also code keywords (for, in, if…) are left out. */
const ENGLISH_WORDS = new Set(`a an the that these those it its is are was were be been do does did can could would should will have has had
you your yourself we they me my to of on at by about between what why how when where which who whose
explain describe tell give introduce compare design implement write solve please discuss talk walk`.split(/\s+/));

/** Chinese pleasantries and fillers that open or close a question without saying what language it is in. */
const PLEASANTRY = '(?:(?:你好|您好|大家好|好的|好吧|好|那个|请问|不好意思|麻烦[你您]?了?|谢谢[你您]?了?|[嗯啊哦噢呃唔])[^\\p{L}\\p{N}]*){1,6}';
const PLEASANTRIES_AROUND = new RegExp(`^[^\\p{L}\\p{N}]*${PLEASANTRY}|${PLEASANTRY}$`, 'gu');

/**
 * The natural language of a question, or undefined when it is not clear (mixed, only technical
 * names or code, fillers). Conservative on purpose: undefined only means no language reminder.
 */
export function detectQuestionLanguage(text: string): 'Chinese' | 'English' | undefined {
    const prose = text
        .replace(/```[\s\S]*?(?:```|$)/g, ' ')
        .replace(/`[^`\n]*`/g, ' ')
        .replace(/https?:\/\/[^\s\u4e00-\u9fff]+/gi, ' ')
        .replace(/"[^"\n]{0,500}"|“[^”\n]{0,500}”|‘[^’\n]{0,500}’|「[^」\n]{0,500}」|『[^』\n]{0,500}』|《[^》\n]{0,500}》|(?<!\w)'[^'\n]{0,500}'(?!\w)/g, ' ')
        .split('\n')
        .filter(line => !/[;{}]\s*$|^\s*(?:\/\/|#include\b|(?:const|let|var)\s[^=]*=|[\w$.[\]]+\s*[-+*/]?=[^=]|(?:def|class|for|while|if|elif|with)\b.*:\s*(?:(?:return|print|break|continue|pass|raise)\b.*)?$)/.test(line))
        .join('\n');
    const commonEnglish = (value: string): number => {
        // Whole words only: parts of identifiers, calls and member access (this.a, what()) do not count.
        const words = value.toLowerCase().match(/(?<![\w.$/-])[a-z]+(?![\w$(/-]|\.\w)/g) ?? [];
        return new Set(words.filter(word => ENGLISH_WORDS.has(word))).size;
    };
    // "你好，Explain deadlock": only pleasantries are Chinese. One common word then tells a question from a name ("你好，Redis").
    const core = prose.replace(PLEASANTRIES_AROUND, ' ');
    if (core !== prose && !/[\u4e00-\u9fff]/.test(core)) return commonEnglish(core) ? 'English' : undefined;
    const chinese = prose.replace(/[嗯啊哦噢呃唔]/g, '').match(/[\u4e00-\u9fff]/g)?.length ?? 0;
    const english = commonEnglish(prose);
    if (chinese >= 2 && english <= 1) return 'Chinese';
    if (!/[\u4e00-\u9fff]/.test(prose) && english >= 2) return 'English';
    return undefined;
}

/** Language hints for a recognition key: Chinese and English in auto mode, otherwise the one language. */
export function recognitionLanguageHints(key: string): string[] {
    const normalized = normalizeRecognitionLanguage(key);
    if (normalized === 'auto') return [...AUTO_DETECT_HINTS];
    return [RECOGNITION_LANGUAGES[normalized].iso639];
}

/** The single `language` parameter for Whisper-style APIs; undefined in auto mode so the service detects it. */
export function transcriptionLanguage(key: string | undefined): string | undefined {
    if (!key) return undefined;
    const normalized = normalizeRecognitionLanguage(key);
    return normalized === 'auto' ? undefined : RECOGNITION_LANGUAGES[normalized].iso639;
}
