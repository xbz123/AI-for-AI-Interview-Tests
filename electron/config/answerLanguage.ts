import { detectQuestionLanguage } from './languages';

/**
 * Reads explicit answer-language requests ("let's switch to English", "接下来用中文回答") so that the
 * program, not the model, settles the language of an answer. Only fixed phrasings count. A false hit
 * would hold for the rest of the meeting, so a phrasing that may be about something else (a UI, an
 * ability, a habit) is left out or counts for one question only, and the model judges it.
 */
export type AnswerLanguage = 'Chinese' | 'English';
/**
 * The standing request; without a language it only ends the one before ("别用英文了"). `once` is the
 * latest request made for a single question.
 */
export interface LanguageRequest { language?: AnswerLanguage; timestamp: number; once?: { language: AnswerLanguage; timestamp: number } }
/** What decides the language besides the current question. */
export interface LanguageEvidence {
    request?: LanguageRequest;
    lastAnswer?: { text: string; timestamp: number };
}

const NAME = '(英文|英语|中文|汉语|普通话|国语|english|chinese|mandarin)';
const ANY_NAME = new RegExp(NAME, 'i');
/** Whether a text names one of the languages at all, as a request or as a topic. */
export const namesLanguage = (text: string): boolean => ANY_NAME.test(text.replace(/\s+/g, ''));
const languageOf = (name: string): AnswerLanguage => /^英|^english/i.test(name) ? 'English' : 'Chinese';

/** Words that make a request hold beyond one question. */
const INTERVIEW = '(?:interview|conversation|session|meeting|call|round)';
const ONWARD = `(?:从现在(?:起|开始)|现在开始|接下来|以后|后面|之后|今后|下面|剩下|全程|from now on|going forward|for the (?:rest|remainder) of (?:the|this|our) ${INTERVIEW}|for the next (?:part|(?:few )?questions))`;
const LEAD = `(?:(?:${ONWARD}|ok|okay|alright|all right|so|now|well|and|then|please|thanks|thank you|great|好(?:的(?!问题|题|部分|环节|时间))?|那么?|嗯|行|不好意思|麻烦|请|我们|咱们|你|您|就|再|还是|都|一律|要不(?!要)|(?:这|下)一?(?:个|道)?(?=问题|题)|的?(?:几个|所有)?(?:问题|题目?|部分|环节|时间))(?![a-z'])\\s*)*`;
const ONWARD_TAIL = `(?: from now on| going forward| from here(?: on)?| for now| for (?:this|the|our) (?!(?:last|final|second|next round)\\b)(?:\\w+ ){0,2}(?:part|rest|remainder|section|half|${INTERVIEW})(?: of (?:the|this|our) ${INTERVIEW})?)`;
const TAIL = `(?:${ONWARD_TAIL}| now| please| instead| if (?:that|it|you)\\b.*)*`;
const WE = "(?:let'?s|let us|we'll|we will|can we|could we|shall we)";
const YOU = '(?:(?:can|could|would|will) you |you can )?(?:please )?';
const VERB = '(?:回答|作答|回复|交流|沟通|面试|继续|进行|提问|聊|说|讲)';

const any = (...sources: string[]) => sources.map(source => new RegExp(source, 'i'));
/** Changing the language, which holds onward. */
const SWITCH = any(
    `^${LEAD}(?:可以|能)?(?:(?:切?换|改|切|转|说|聊|讲)(?:成|回|到|为)|[换切]|回到)(?:用|说|讲)?${NAME}(?:来)?${VERB}?(?:吧|了)*$`,
    `^${LEAD}(?:(?:${WE}(?: just)?|we can|(?:can|could) you|i'd like to|i would like to|we're going to) )?(?:please )?(?:switch|change|move|go)(?: back)?(?: over)? to ${NAME}${TAIL}$`,
    `^${LEAD}you can (?:switch|change|go) back to ${NAME}${TAIL}$`,
    `^${LEAD}you can (?:speak|use|(?:answer|respond|reply|talk) in) ${NAME} now$`,
    `^${LEAD}${WE} (?:continue|carry on|proceed|stay|stick|speak|talk|use|go)(?: in| with| to)? ${NAME}${TAIL}$`,
);
/** Words that show a change is meant for this conversation, not for a setting or a text. */
const BETWEEN_US = /现在|接下来|下面|from now on|going forward|let'?s|(?:can|could|shall) we|我们|咱们|吧$/i;
const NEEDS_US = /改|转|可以|能|[换切](?!成|回|到|为|换)/;
/** A way of answering: for one question, unless it says onward or "我们…吧". */
const ANSWER_IN = any(
    `^${LEAD}(?:能不能|能否|可不可以|可以|能)?(?:使?用|以)${NAME}(?:来)?(?:${VERB}(?:问题)?)?(?:就行|就好|就可以)?(?:吧|吗|了)*$`,
    `^${LEAD}(?:可以|能)?(?:说|讲)${NAME}(?:吧|了)?$`,
    `^${LEAD}${NAME}${VERB}?吧$`,
    `^${LEAD}${YOU}(?:(?:answer|respond|reply|speak|talk) in|use) ${NAME}${TAIL}$`,
    `^${LEAD}in ${NAME}(?: please)?$`,
);
const SAYS_ONWARD = new RegExp(`(?:${ONWARD}|${ONWARD_TAIL})(?!.*吗$)|(?:我们|咱们|还是|就).*吧$|(?:可以|能).*了$`, 'i');
/** The same with its subject: only ever that question. */
const ANSWER_THIS_IN = any(
    `^${LEAD}(?:能不能|能否|可不可以|可以|能)?(?:用|以)${NAME}(?:来)?(?:(?:介绍|解释|说明|描述|阐述|概括|总结|谈谈|讲讲|说说|讲一下|说一下)(?!的).*|(?:回答|作答|回复)(?:\\s.+|这.*))$`,
    `^${LEAD}${YOU}(?:introduce yourself|tell me about yourself|(?:answer|explain|describe|say|repeat|summarize) (?:it|this|that|the next)(?: question| one| again)?) in ${NAME}(?: please)?$`,
);
const REJECT = any(
    `^${LEAD}(?:不要|不用|不需要|不必|不想|别|勿)(?:再)?(?:用|说|讲|(?:切?换|改|切)(?:成|到|回))?${NAME}(?:来)?${VERB}?(?:吧|了)*$`,
    `^${LEAD}(?:actually )?(?:no )?(?:please |let's )?(?:don't|do not|stop|no more) ?(?:(?:answer|respond|reply|speak|talk|switch|change|us)(?:e|ing)?(?: back)?(?: in| to)? )?${NAME}(?: anymore)?${TAIL}$`,
);
/** Sounds like moving to a language without being read for certain: "剩下的用中文来就可以". */
const HINT = new RegExp(`(?:用|说|讲|聊|回到)${NAME}(?:$|就|来|吧|了|${VERB})|\\b(?:in|to|use|using|speak|speaking) ${NAME}(?:$| now| for| from| if| please| instead| again)`, 'i');
const HINT_ONWARD = new RegExp(`${ONWARD}|就行|就好|就可以|回到|let'?s|you can|feel free|\\brest\\b|\\bnow\\b|i'd like`, 'i');
/** Short remarks that only make sense about this conversation: "咱们中文来吧", "English only". */
const HINT_SHORT = new RegExp(`^${LEAD}(?:(?:可以|能)(?:切?换|改)(?:成|到|回)${NAME}吗|试试(?:用|说)?${NAME}|(?:用|说|讲)?${NAME}(?:来|就好|就行|就可以|${VERB}(?:就|比较|更|吧))|${NAME}(?:部分|环节)(?:就|已经)?(?:先)?(?:到这|结束))|(?:^| )(?:do|try|prefer) ${NAME}$|(?:^| )${NAME} (?:only|please)$`, 'i');
const CONDITION = /^(?:如果|要是|假如|除非|(?:if|when|unless|suppose)\b)/i;
const ONLY_LEAD = new RegExp(`^${LEAD}$`, 'i');

const plainSpeech = (text: string): string => text
        .replace(/"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’|「[^」\n]*」|『[^』\n]*』|`[^`\n]*`/g, ' " ') // quoted words are not the speaker's request
        .normalize('NFKC').replace(/’/g, "'")
        .replace(/(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '');

/** The answer-language request of one turn; `standing` when it holds beyond that turn's own question. */
export function languageRequest(text: string): { language?: AnswerLanguage; standing: boolean } | undefined {
    if (!namesLanguage(text)) return undefined;
    const plain = plainSpeech(text);
    let found: { language: AnswerLanguage; standing: boolean } | undefined;
    let rejected = false;
    for (const sentence of plain.split(/[。.!?;\n]+/)) {
        if (!ANY_NAME.test(sentence) || CONDITION.test(sentence.trim())) continue;
        const clauses: string[] = [];
        let lead = '';
        for (const part of sentence.split(/[,:]+/)) {
            const clause = `${lead}${part.replace(/\s+/g, ' ').trim()}`;
            // "From now on, …" and "好的，…" belong to the clause they open.
            if (clause.length <= 60 && ONLY_LEAD.test(clause)) lead = clause && `${clause} `;
            else { clauses.push(clause); lead = ''; }
        }
        for (const clause of clauses) {
            if (clause.length > 160 || !ANY_NAME.test(clause)) continue;
            const match = (patterns: RegExp[]) => patterns.map(pattern => clause.match(pattern)).find(Boolean)?.[1];
            const switched = match(SWITCH), answerIn = match(ANSWER_IN), rejects = match(REJECT);
            const name = switched ?? answerIn ?? match(ANSWER_THIS_IN);
            if (name) {
                // "点击按钮，切换到英文，页面怎么更新" is about a page; "这个先到这里，我们换成英文" is not.
                const betweenUs = BETWEEN_US.test(clause) || rejected;
                if (switched && (clauses.length > 1 || NEEDS_US.test(clause)) && !betweenUs) continue;
                const language = languageOf(name);
                // "Let's switch to English. Introduce yourself in English." still switches.
                const standing = !!switched || (!!answerIn && SAYS_ONWARD.test(clause) && (clauses.length === 1 || betweenUs)) || (!!found?.standing && found.language === language);
                found = { language, standing };
            } else if (rejects) {
                rejected = true;
                if (found?.language === languageOf(rejects)) found = undefined;
            }
        }
    }
    return found ?? (rejected ? { standing: true } : undefined);
}

/**
 * The latest standing request among what the interviewer and the user said or typed, by time. Words that
 * seem to move to the other language end it (or suspend it for one question) without setting a new one:
 * the model then judges, instead of being told to keep a language the speakers may have left.
 */
export function latestLanguageRequest(rows: Iterable<{ speaker: string; text: string; timestamp: number }>): LanguageRequest | undefined {
    let standing: Omit<LanguageRequest, 'once'> | undefined, once: LanguageRequest['once'];
    const naming = [...rows].filter(row => (row.speaker === 'interviewer' || row.speaker === 'user') && namesLanguage(row.text));
    for (const { text, timestamp } of naming.sort((a, b) => a.timestamp - b.timestamp)) {
        const request = languageRequest(text);
        if (request?.standing) {
            standing = { ...(request.language ? { language: request.language } : {}), timestamp };
            once = undefined;
        } else if (request?.language) once = { language: request.language, timestamp };
        else if (standing?.language) for (const part of plainSpeech(text).split(/[。.!?;\n]+/)) {
            const clauses = part.split(/[,:]+/).map(clause => clause.replace(/\s+/g, ' ').trim());
            const short = clauses.map(clause => clause.match(HINT_SHORT)?.[0]).find(Boolean);
            const hint = short ?? part.trim().match(HINT)?.[0];
            if (!hint) continue;
            const language = languageOf(hint.match(ANY_NAME)![1]);
            // "英文部分结束了" leaves the language it names; everything else moves to it.
            if ((language === standing.language) !== /(?:部分|环节)/.test(short ?? '')) continue;
            if (short || HINT_ONWARD.test(part)) { standing = { timestamp }; break; }
            once = { language, timestamp };
        }
    }
    const timestamp = standing?.timestamp ?? once?.timestamp;
    return timestamp === undefined ? undefined : { ...standing, timestamp, ...(once ? { once } : {}) };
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
 * answer; otherwise the latest standing request of the meeting holds. A command against what was just
 * asked is worse than none, so an unread mention in the question, or another language asked for since
 * the last answer, leaves it to the model.
 */
export function decideAnswerLanguage(question: string, { request, lastAnswer }: LanguageEvidence): { language: AnswerLanguage; reason: 'request' | 'revision' } | undefined {
    const asked = languageRequest(question);
    if (asked?.language) return { language: asked.language, reason: 'request' };
    if (namesLanguage(question)) return undefined;
    if (lastAnswer && Math.max(request?.timestamp ?? 0, request?.once?.timestamp ?? 0) <= lastAnswer.timestamp && isRevision(question)) {
        const language = detectQuestionLanguage(lastAnswer.text);
        return language && { language, reason: 'revision' };
    }
    if (!request?.language) return undefined;
    const { once } = request;
    if (once && once.language !== request.language && !(lastAnswer && lastAnswer.timestamp > once.timestamp)) return undefined;
    return { language: request.language, reason: 'request' };
}
