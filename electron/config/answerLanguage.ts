import { detectQuestionLanguage } from './languages';

/**
 * Reads explicit answer-language requests ("let's switch to English", "接下来用中文回答") so that the
 * program, not the model, settles the language of an answer. Only fixed phrasings count and a miss is
 * cheap (the model then judges by itself), while a false hit holds for the rest of the meeting: when
 * in doubt, leave a phrasing out.
 */
export type AnswerLanguage = 'Chinese' | 'English';
/** A standing request; without a language it only ends the one before ("别用英文了"). */
export interface LanguageRequest { language?: AnswerLanguage; timestamp: number }
/** What decides the language besides the current question. */
export interface LanguageEvidence {
    request?: LanguageRequest;
    lastAnswer?: { text: string; timestamp: number };
}

const NAME = '(英文|英语|中文|汉语|普通话|国语|english|chinese|mandarin)';
const ANY_NAME = new RegExp(NAME, 'i');
const languageOf = (name: string): AnswerLanguage => /^英|^english/i.test(name) ? 'English' : 'Chinese';

/** Words that make a request hold beyond one question. */
const ONWARD = '(?:从现在(?:起|开始)|现在开始|接下来|以后|后面|之后|今后|下面|剩下|还是|都|一律|from now on|going forward)';
const LEAD = `(?:(?:${ONWARD}|ok|okay|alright|all right|so|now|well|and|then|please|thanks|thank you|great|好的?|那么?|嗯|行|不好意思|麻烦|请|我们|咱们|你|您|就|再|要不(?!要)|的?(?:问题|部分|环节|时间))(?![a-z'])\\s*)*`;
const ONWARD_TAIL = "(?: from now on| going forward| from here(?: on)?| for now| for (?:this|the|our) (?:\\w+ ){0,2}(?:part|rest|remainder|section|half|interview|round|conversation|session)\\b.*)";
const TAIL = `(?:${ONWARD_TAIL}| now| please| instead| if (?:that|it|you)\\b.*)*`;
const WE = "(?:let'?s|let us|we'll|we will|can we|could we|shall we)";
const YOU = '(?:(?:can|could|would|will) you )?(?:please )?';

/** Switching always holds onward. */
const SWITCH = [
    `^${LEAD}(?:切?换|改|切|转)(?:成|回|到|为)?(?:用|说|讲)?${NAME}(?:来)?(?:回答|作答|回复|交流|沟通|面试|继续|进行|提问|聊|说|讲)?(?:吧|了)*$`,
    `^${LEAD}(?:${WE} )?(?:please )?(?:switch|change|move|go)(?: back)?(?: over)? to ${NAME}${TAIL}$`,
    `^${LEAD}${WE} (?:continue|carry on|proceed|stay|stick|speak|talk)(?: in| with| to)? ${NAME}${TAIL}$`,
].map(source => new RegExp(source, 'i'));
/** A bare way of answering: holds onward when said alone or with such a word, otherwise for its question. */
const ANSWER_IN = [
    `^${LEAD}(?:能不能|能否|可不可以|可以|能)?(?:用|以)${NAME}(?:来)?(?:(?:回答|作答|回复|交流|沟通|面试|继续|进行|聊|说|讲)(?:问题)?)?(?:吧|吗)?$`,
    `^${LEAD}(?:说|讲)${NAME}(?:吧)?$`,
    `^${LEAD}${YOU}(?:answer|respond|reply|speak|talk) in ${NAME}${TAIL}$`,
    `^${LEAD}in ${NAME}(?: please)?$`,
].map(source => new RegExp(source, 'i'));
/** The same with its subject: only that question. */
const ANSWER_THIS_IN = [
    `^${LEAD}(?:能不能|能否|可不可以|可以|能)?(?:用|以)${NAME}(?:来)?(?:(?:介绍|解释|说明|描述|阐述|概括|总结|谈谈|讲讲|说说|讲一下|说一下).*|(?:回答|作答|回复)(?:\\s.+|这.*))$`,
    `^${LEAD}${YOU}(?:introduce yourself|tell me about yourself|(?:answer|explain|describe|say|repeat|summarize) (?:it|this|that)(?: question| again)?) in ${NAME}(?: please)?$`,
].map(source => new RegExp(source, 'i'));
const REJECT = new RegExp(`(?:(?<!要)不要|不用|不想|别|勿)(?:再)?(?:用|说|讲|换成|换到|切换到|改成)?${NAME}|\\b(?:don't|do not|stop|no more)(?: \\w+){0,2} ${NAME}`, 'i');
const CONDITION = /^(?:如果|要是|假如|除非|(?:if|when|unless)\b)/i;
const ONLY_LEAD = new RegExp(`^${LEAD}$`, 'i');
const ONWARD_WORD = new RegExp(`${ONWARD}|${ONWARD_TAIL}`, 'i');

/** The answer-language request of one turn; `standing` when it holds beyond that turn's own question. */
export function languageRequest(text: string): { language?: AnswerLanguage; standing: boolean } | undefined {
    if (!ANY_NAME.test(text.replace(/\s+/g, ''))) return undefined;
    const plain = text
        .replace(/"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’|「[^」\n]*」|『[^』\n]*』|`[^`\n]*`/g, ' " ') // quoted words are not the speaker's request
        .normalize('NFKC').replace(/’/g, "'")
        .replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '');
    let found: { language: AnswerLanguage; standing: boolean; bare: boolean } | undefined;
    let rejected = false, otherWords = false;
    for (const sentence of plain.split(/[。.!?;\n]+/)) {
        if (CONDITION.test(sentence.trim())) { otherWords = true; continue; }
        let lead = '';
        for (const part of sentence.split(/[,:、]+/)) {
            const clause = `${lead}${part.replace(/\s+/g, ' ').trim()}`;
            // "From now on, …" and "好的，…" belong to the clause they open.
            if (ONLY_LEAD.test(clause)) { lead = clause && `${clause} `; continue; }
            lead = '';
            const match = (patterns: RegExp[]) => patterns.map(pattern => clause.match(pattern)).find(Boolean)?.[1];
            const switched = match(SWITCH), answerIn = match(ANSWER_IN), answerThis = match(ANSWER_THIS_IN);
            const name = switched ?? answerIn ?? answerThis;
            if (name) found = { language: languageOf(name), standing: !!switched || ONWARD_WORD.test(clause), bare: !!answerIn };
            else if (REJECT.test(clause)) rejected = true;
            else otherWords = true;
        }
    }
    if (found) return { language: found.language, standing: found.standing || (found.bare && !otherWords) };
    return rejected ? { standing: true } : undefined;
}

/** The latest standing request among what the interviewer and the user said or typed, by time. */
export function latestLanguageRequest(rows: Iterable<{ speaker: string; text: string; timestamp: number }>): LanguageRequest | undefined {
    let latest: LanguageRequest | undefined;
    for (const { speaker, text, timestamp } of rows) {
        if ((speaker !== 'interviewer' && speaker !== 'user') || (latest && timestamp < latest.timestamp)) continue;
        const request = languageRequest(text);
        if (request?.standing) latest = { ...(request.language ? { language: request.language } : {}), timestamp };
    }
    return latest;
}

/** A question that only asks to reshape the previous answer ("再短一点", "make it shorter"). */
const REVISION = [
    /^(?:太长了?|太短了?|太复杂了?)?(?:请|麻烦)?你?(?:能不能|可以|能)?(?:帮我)?把?(?:它|这个|上面的?|刚才的?)?(?:回答|答案)?(?:说得|讲得|写得|改得)?(?:再|更|稍微|尽量)*(?:简短|简洁|简单|精简|短|长|详细|具体|通俗|口语化?)(?:一点儿?|一些|点|些)(?:吧|吗)?$/,
    /^(?:请|麻烦)?你?(?:能不能|可以|能)?(?:帮我)?(?:换个说法|重新?说一遍|(?:简化|缩短|精简|扩展|润色)(?:一下|一点)?(?:这个|上面的?|刚才的?|它)?(?:回答|答案)?)(?:吧|吗)?$/,
    /^(?:(?:can|could|would) you )?(?:please )?(?:make (?:it|this|that|the answer) (?:a (?:bit|little) )?(?:shorter|longer|simpler|briefer|clearer|more (?:concise|detailed|casual|natural))|(?:be )?(?:a (?:bit|little) )?(?:shorter|briefer|more (?:concise|detailed))|(?:shorten|rephrase|reword|simplify|condense|expand)(?: (?:it|this|that|the answer|your answer))?)(?: please)?$/i,
];
function isRevision(question: string): boolean {
    const text = question.normalize('NFKC').replace(/[\s,.!?。、~]+/g, ' ').trim();
    const compact = text.replace(/(?<=[\u4e00-\u9fff]) (?=[\u4e00-\u9fff])/g, '');
    return REVISION.some(pattern => pattern.test(compact));
}

/**
 * The language the program can settle, or undefined when the model has to judge. The current question
 * comes first; a revision keeps the language of the answer it revises unless a switch came after that
 * answer; otherwise the latest standing request of the meeting holds.
 */
export function decideAnswerLanguage(question: string, { request, lastAnswer }: LanguageEvidence): { language: AnswerLanguage; reason: 'request' | 'revision' } | undefined {
    const asked = languageRequest(question);
    if (asked) return asked.language && { language: asked.language, reason: 'request' };
    if (lastAnswer && !(request && request.timestamp > lastAnswer.timestamp) && isRevision(question)) {
        const language = detectQuestionLanguage(lastAnswer.text);
        if (language) return { language, reason: 'revision' };
    }
    return request?.language && { language: request.language, reason: 'request' };
}
