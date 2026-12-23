// SessionTracker.ts
// Manages session state, transcript arrays and context windows.
// Extracted from IntelligenceManager to decouple state management from LLM orchestration.

import { isVerboseLogging } from './verboseLog';
import type { GenerationMetadata } from '../src/types/generationMetadata';
import type { FrozenSpeech } from './audio/MeetingSttSession';
import { latestLanguageRequest, namesLanguage, type LanguageRequest } from './config/answerLanguage';
import { heardKey, type HeardSpeech, type SpokenItem } from './llm/answerGeneration';

export interface TranscriptSegment {
    marker?: string;
    speaker: string;
    text: string;
    timestamp: number;
    final: boolean;
    confidence?: number;
    generation?: GenerationMetadata;
    /** Stable STT segment identity; a later revision with the same ID updates the stored text. */
    segmentId?: string;
    /**
     * Input only: text written for a segment STT has not confirmed (a dictated question frozen
     * before its final). It never overwrites a confirmed final; the next STT final replaces it.
     */
    provisional?: boolean;
}

// Context item matching Swift ContextManager structure
export interface ContextItem {
    role: 'interviewer' | 'user' | 'assistant';
    text: string;
    timestamp: number;
    segmentId?: string;
    /** When the current text of an STT segment was stored, and the one text it replaced. */
    textSince?: number;
    previous?: { text: string; since: number };
}

export interface AssistantResponse {
    text: string;
    timestamp: number;
    questionContext: string;
    generation?: GenerationMetadata;
}

/** The transcript reads used by answer generation; SessionTracker is the live view. */
export interface TranscriptView {
    getContext(lastSeconds?: number): ContextItem[];
    getContextWithInterim(lastSeconds?: number): ContextItem[];
    getFormattedContext(lastSeconds?: number): string;
    getFormattedContextWithInterim(lastSeconds?: number): string;
    getLastInterimInterviewer(): TranscriptSegment | null;
    getAssistantResponseHistory(): AssistantResponse[];
    getLastAssistantMessage(): string | null;
    /** The latest standing answer-language request of the whole meeting, not only of the recent context. */
    getLanguageRequest(): LanguageRequest | undefined;
    getDetectedCodingQuestion(): { question: string | null; source: 'screenshot' | 'transcript' | null };
}

/** Conversation, assistant replies and coding question as they stood when an action began. */
export interface ConversationBase {
    readonly cutoffAt: number;
    readonly items: readonly ContextItem[];
    readonly responses: readonly AssistantResponse[];
    /** Lines naming a language that `items` does not hold: older ones, and the interviewer sentence still open. */
    readonly languageLines: readonly TranscriptSegment[];
    readonly coding: { readonly question: string | null; readonly source: 'screenshot' | 'transcript' | null };
}

/** An assembled request passed through addTranscript; never stored as a transcript line. */
function isInternalPrompt(text: string): boolean {
    return text.startsWith("CONTEXT:");
}

export function formatTranscriptItems(items: readonly ContextItem[]): string {
    return items.map(item => {
        const label = item.role === 'interviewer' ? 'INTERVIEWER' :
            item.role === 'user' ? 'ME' :
                'ASSISTANT (PREVIOUS SUGGESTION)';
        return `[${label}]: ${item.text}`;
    }).join('\n');
}

export class SessionTracker {
    // Context management (mirrors Swift ContextManager)
    private contextItems: ContextItem[] = [];
    private readonly contextWindowDuration: number = 120; // 120 seconds
    private readonly maxContextItems: number = 500;

    // Last assistant message for follow-up mode
    private lastAssistantMessage: string | null = null;

    // Temporal RAG: Track all assistant responses in session for anti-repetition
    private assistantResponseHistory: AssistantResponse[] = [];

    // Meeting metadata
    private currentMeetingMetadata: {
        title?: string;
        practice?: boolean;
    } | null = null;

    // Full Session Tracking (Persisted). Append-only for the whole meeting (apart from replacing
    // the text of the same STT segment) so the saved meeting keeps every line; the model's
    // bounded context is contextItems, evicted separately.
    private fullTranscript: TranscriptSegment[] = [];
    // Segment IDs whose stored text is a provisional stand-in, not yet confirmed by an STT final.
    private provisionalSegments = new Set<string>();
    private fullUsage: any[] = []; // UsageInteraction
    private sessionStartTime: number = Date.now();

    // Interviewer words the successful What to Answer presses read, and the same before the last new question.
    private heard: HeardSpeech = new Map();
    private heardBefore: HeardSpeech = new Map();

    // Track interim interviewer segment
    private lastInterimInterviewer: TranscriptSegment | null = null;
    private lastInterimReceivedAt = 0;

    // Detected coding question from transcript or screenshot extraction
    private detectedCodingQuestion: string | null = null;
    private codingQuestionSource: 'screenshot' | 'transcript' | null = null;
    private codingQuestionSetAt: number | null = null;

    // Rolling buffer for multi-segment interviewer question detection
    private recentInterviewerBuffer: { text: string; timestamp: number }[] = [];
    private static readonly INTERVIEWER_BUFFER_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
    // Screenshot-detected question stays sticky for 3 min before transcript can override
    private static readonly SCREENSHOT_STALE_MS = 3 * 60 * 1000;

    // ============================================
    // Configuration
    // ============================================

    public setMeetingMetadata(metadata: any): void {
        this.currentMeetingMetadata = metadata;
    }

    public getMeetingMetadata() {
        return this.currentMeetingMetadata;
    }

    // ============================================
    // Coding Question Tracking
    // ============================================

    /**
     * Set the current coding question.
     * Priority rules (avoids stale Q1 blocking Q2 detection in multi-question interviews):
     *  - Screenshot → always stored immediately (explicit user action via Solve)
     *  - Transcript → stored if nothing is known yet, OR if existing question is also from
     *    transcript (newer detection = newer question), OR if screenshot question is stale
     *    (> 3 min old — user likely moved to the next question)
     */
    setCodingQuestion(question: string, source: 'screenshot' | 'transcript'): void {
        const now = Date.now();
        const trimmed = question.trim();
        if (!trimmed) return;

        if (this.detectedCodingQuestion === null) {
            // Nothing stored — accept any source
            this.detectedCodingQuestion = trimmed;
            this.codingQuestionSource = source;
            this.codingQuestionSetAt = now;
            console.log(`[SessionTracker] Coding question stored`, { source, length: trimmed.length });
            return;
        }

        if (source === 'screenshot') {
            // Screenshot always updates immediately (explicit user Solve action)
            this.detectedCodingQuestion = trimmed;
            this.codingQuestionSource = source;
            this.codingQuestionSetAt = now;
            console.log(`[SessionTracker] Coding question updated via screenshot`, { length: trimmed.length });
            return;
        }

        // source === 'transcript'
        const isStale = this.codingQuestionSetAt !== null
            && (now - this.codingQuestionSetAt) > SessionTracker.SCREENSHOT_STALE_MS;
        const canOverride = this.codingQuestionSource === 'transcript' || isStale;

        if (canOverride) {
            this.detectedCodingQuestion = trimmed;
            this.codingQuestionSource = source;
            this.codingQuestionSetAt = now;
            console.log(`[SessionTracker] Coding question updated via transcript`, { source: this.codingQuestionSource, stale: isStale, length: trimmed.length });
        } else {
            console.log(`[SessionTracker] Transcript question ignored — screenshot question is recent (< ${SessionTracker.SCREENSHOT_STALE_MS / 1000}s)`);
        }
    }

    getDetectedCodingQuestion(): { question: string | null; source: 'screenshot' | 'transcript' | null } {
        return { question: this.detectedCodingQuestion, source: this.codingQuestionSource };
    }

    clearCodingQuestion(): void {
        this.detectedCodingQuestion = null;
        this.codingQuestionSource = null;
        this.codingQuestionSetAt = null;
        this.recentInterviewerBuffer = [];
    }

    /**
     * Heuristic to decide if an interviewer statement looks like a coding question.
     * Requires ≥2 of the signal patterns and minimum length to avoid false positives
     * on casual conversation ("can you implement X?" → yes, "sounds good!" → no).
     */
    private looksLikeCodingQuestion(text: string): boolean {
        if (text.length < 50) return false;
        const patterns = [
            /\b(implement|write|code|solve|design|build|create)\b/i,
            /\b(given\s+(an?|the)\s+(array|string|list|tree|graph|matrix|number|integer|node|linked list|stack|queue|heap))\b/i,
            /\b(return|find\s+(all|the|a|any)|count|check\s+if|determine|calculate|maximize|minimize|sort)\b/i,
            /\b(function|method|algorithm|data structure|class)\b/i,
            /\b(O\(n\)|time complexity|space complexity|optimal|efficient|brute force)\b/i,
            /\b(two sum|three sum|binary search|dynamic programming|BFS|DFS|palindrome|anagram|substring|subarray|rotation)\b/i,
        ];
        const matchCount = patterns.filter(p => p.test(text)).length;
        return matchCount >= 2;
    }

    // ============================================
    // Context Management
    // ============================================

    /**
     * Add a transcript segment to context.
     * Only stores FINAL transcripts.
     * Returns { role, isRefinementCandidate } so the engine can decide whether to trigger follow-up.
     */
    addTranscript(segment: TranscriptSegment): { role: 'interviewer' | 'user' | 'assistant' } | null {
        if (!segment.final) return null;

        const role = this.mapSpeakerToRole(segment.speaker);
        const text = segment.text.trim();

        if (!text) return null;

        const { provisional, ...row } = segment;
        const segmentId = row.segmentId;

        // A corrected final of the same STT segment replaces the stored text instead of adding a turn.
        if (segmentId) {
            const existing = this.contextItems.findLast(item => item.segmentId === segmentId);
            const stored = this.fullTranscript.findLast(item => item.segmentId === segmentId);
            if (existing || stored) {
                // A stand-in never overwrites text an STT final confirmed.
                if (provisional && !this.provisionalSegments.has(segmentId)) return null;
                if (!provisional) this.provisionalSegments.delete(segmentId);
                if (existing && existing.text !== text) {
                    existing.previous = { text: existing.text, since: existing.textSince ?? existing.timestamp };
                    existing.textSince = Date.now();
                    existing.text = text;
                }
                if (stored) stored.text = text;
                // Only the context held it (its earlier text was an internal prompt): store the line now.
                else if (existing && !isInternalPrompt(text)) this.storeTranscriptLine({ ...row, text, timestamp: existing.timestamp });
                return null;
            }
        }

        // Deduplicate: check if this exact item already exists
        const lastItem = this.contextItems[this.contextItems.length - 1];
        if (lastItem &&
            lastItem.role === role &&
            Math.abs(lastItem.timestamp - segment.timestamp) < 500 &&
            lastItem.text === text) {
            return null;
        }

        if (segmentId) {
            if (provisional) this.provisionalSegments.add(segmentId);
            else this.provisionalSegments.delete(segmentId);
        }

        this.contextItems.push({
            role,
            text,
            timestamp: segment.timestamp,
            ...(segment.segmentId ? { segmentId: segment.segmentId, textSince: Date.now() } : {}),
        });

        this.evictOldEntries();

        // Filter out internal system prompts that might be passed via IPC
        if (!isInternalPrompt(text)) this.storeTranscriptLine(row);

        return { role };
    }

    private storeTranscriptLine(segment: TranscriptSegment): void {
        this.fullTranscript.push(segment);
    }

    /**
     * Add assistant-generated message to context
     */
    addAssistantMessage(text: string, generation?: GenerationMetadata): void {
        console.log(`[SessionTracker] addAssistantMessage called`, { length: text.length });

        // Natively-style filtering
        if (!text) return;

        const cleanText = text.trim();
        if (!cleanText) return;

        this.contextItems.push({
            role: 'assistant',
            text: cleanText,
            timestamp: Date.now()
        });

        // Also add to fullTranscript so it persists in the session history
        this.fullTranscript.push({
            speaker: 'assistant',
            text: cleanText,
            timestamp: Date.now(),
            final: true,
            confidence: 1.0,
            generation,
        });

        this.lastAssistantMessage = cleanText;

        // Temporal RAG: Track response history for anti-repetition
        this.assistantResponseHistory.push({
            text: cleanText,
            timestamp: Date.now(),
            questionContext: this.getLastInterviewerTurn() || 'unknown',
            generation,
        });

        // Keep history bounded (last 10 responses)
        if (this.assistantResponseHistory.length > 10) {
            this.assistantResponseHistory = this.assistantResponseHistory.slice(-10);
        }

        console.log(`[SessionTracker] lastAssistantMessage updated, history size: ${this.assistantResponseHistory.length}`);
        this.evictOldEntries();
    }

    /**
     * Handle incoming transcript from native audio service
     */
    handleTranscript(segment: TranscriptSegment): { role: 'interviewer' | 'user' | 'assistant' } | null {
        // Track interim segments for interviewer to prevent data loss on stop
        if (segment.speaker === 'user') {
            if (isVerboseLogging() && (Math.random() < 0.05 || segment.final)) {
                console.log(`[SessionTracker] RX User Segment`, { final: segment.final, length: segment.text.length });
            }
        }
        if (segment.speaker === 'interviewer') {
            if (isVerboseLogging() && (Math.random() < 0.05 || segment.final)) {
                console.log(`[SessionTracker] RX Interviewer Segment`, { final: segment.final, length: segment.text.length });
            }

            if (!segment.final) {
                this.lastInterimInterviewer = segment;
                this.lastInterimReceivedAt = Date.now();
            } else {
                // A late final or correction of another sentence does not end the one still open.
                const openId = this.lastInterimInterviewer?.segmentId;
                if (!openId || !segment.segmentId || openId === segment.segmentId) this.lastInterimInterviewer = null;

                // Add segment to rolling buffer and evict old entries
                this.recentInterviewerBuffer.push({ text: segment.text, timestamp: segment.timestamp });
                const bufferCutoff = Date.now() - SessionTracker.INTERVIEWER_BUFFER_WINDOW_MS;
                this.recentInterviewerBuffer = this.recentInterviewerBuffer.filter(e => e.timestamp >= bufferCutoff);

                // Test single segment first; if no match, test accumulated recent turns
                // (interviewer may state a problem across multiple speech segments)
                if (this.looksLikeCodingQuestion(segment.text)) {
                    this.setCodingQuestion(segment.text, 'transcript');
                } else if (this.recentInterviewerBuffer.length > 1) {
                    const combinedText = this.recentInterviewerBuffer.map(e => e.text).join(' ');
                    if (this.looksLikeCodingQuestion(combinedText)) {
                        this.setCodingQuestion(combinedText, 'transcript');
                    }
                }
            }
        }

        return this.addTranscript(segment);
    }

    // ============================================
    // Context Accessors
    // ============================================

    /**
     * Get context items within the last N seconds
     */
    getContext(lastSeconds: number = 120): ContextItem[] {
        const cutoff = Date.now() - (lastSeconds * 1000);
        return this.contextItems.filter(item => item.timestamp >= cutoff);
    }

    getLastAssistantMessage(): string | null {
        return this.lastAssistantMessage;
    }

    getAssistantResponseHistory(): AssistantResponse[] {
        return this.assistantResponseHistory;
    }

    /** `lines` are the interviewer's stored lines of the whole meeting, also those the recent context no longer holds. */
    getHeardSpeech(): { heard: HeardSpeech; heardBefore: HeardSpeech; lines: SpokenItem[] } {
        const lines = this.fullTranscript.map(row => ({ role: this.mapSpeakerToRole(row.speaker), text: row.text, timestamp: row.timestamp, segmentId: row.segmentId }))
            .filter(row => row.role === 'interviewer');
        return { heard: this.heard, heardBefore: this.heardBefore, lines };
    }

    /** A What to Answer that read these items succeeded; `repeated` when it answered the last question again. */
    markHeard(items: readonly ContextItem[], repeated: boolean): void {
        if (!repeated) this.heardBefore = this.heard;
        this.heard = new Map([...this.heard, ...items.filter(item => item.role === 'interviewer').map(item => [heardKey(item), item.text] as const)]);
    }

    getLastInterimInterviewer(): TranscriptSegment | null {
        return this.lastInterimInterviewer;
    }

    /**
     * Context items for LLM prompts, including the latest interim interviewer
     * partial when finals have not caught up yet. The window counts from when a
     * sentence got its latest words, not from when it began: a provider may keep
     * one sentence open for minutes.
     */
    getContextWithInterim(lastSeconds: number = 120): ContextItem[] {
        const cutoff = Date.now() - (lastSeconds * 1000);
        const contextItems = this.contextItems.filter(item => (item.textSince ?? item.timestamp) >= cutoff);

        const lastInterim = this.lastInterimInterviewer;
        if (lastInterim && lastInterim.text.trim().length > 0 && this.lastInterimReceivedAt >= cutoff) {
            // Two sentences may begin within a millisecond, so only the identity tells them apart.
            const lastItem = contextItems[contextItems.length - 1];
            const isDuplicate = lastInterim.segmentId
                ? this.contextItems.some(item => item.segmentId === lastInterim.segmentId)
                : lastItem?.role === 'interviewer' && lastItem.text === lastInterim.text;

            if (!isDuplicate) {
                contextItems.push({
                    role: 'interviewer',
                    text: lastInterim.text,
                    timestamp: lastInterim.timestamp,
                });
            }
        }

        // By when each sentence began, as in frozenView: an open one may be older than later finals.
        return contextItems.sort((a, b) => a.timestamp - b.timestamp);
    }

    /**
     * Get formatted context string for LLM prompts
     */
    getFormattedContext(lastSeconds: number = 120): string {
        return this.formatContextItems(this.getContext(lastSeconds));
    }

    /**
     * Formatted context including rolling interim interviewer speech.
     */
    getFormattedContextWithInterim(lastSeconds: number = 120): string {
        return this.formatContextItems(this.getContextWithInterim(lastSeconds));
    }

    /**
     * Copies the state an action reads when it begins. Later live writes, including revisions of
     * old segments and coding-question detection, never change the copy.
     */
    captureBase(cutoffAt: number): ConversationBase {
        // Only what was current at the cutoff: a segment stored or revised later keeps its earlier
        // text when that is known, otherwise it is left to the collector or omitted, never guessed.
        const atCutoff = (item: ContextItem): ContextItem | undefined => {
            if (item.timestamp > cutoffAt) return undefined;
            const current = { text: item.text, since: item.textSince ?? item.timestamp };
            const version = [current, item.previous].find(candidate => candidate && candidate.since <= cutoffAt);
            return version && Object.freeze({ role: item.role, text: version.text, timestamp: item.timestamp,
                ...(item.segmentId ? { segmentId: item.segmentId, textSince: version.since } : {}) });
        };
        const open = this.lastInterimInterviewer;
        const inContext = new Set(this.contextItems.map(item => item.segmentId));
        const coding = this.codingQuestionSetAt !== null && this.codingQuestionSetAt > cutoffAt
            ? { question: null, source: null } : this.getDetectedCodingQuestion();
        return Object.freeze({
            cutoffAt,
            items: Object.freeze(this.contextItems.map(atCutoff).filter((item): item is ContextItem => !!item)),
            responses: Object.freeze(this.assistantResponseHistory.filter(response => response.timestamp <= cutoffAt).map(response => Object.freeze({ ...response }))),
            coding: Object.freeze(coding),
            languageLines: Object.freeze([...this.fullTranscript, ...(open && this.lastInterimReceivedAt <= cutoffAt ? [open] : [])]
                .filter(row => row.timestamp <= cutoffAt && !(row.segmentId && inContext.has(row.segmentId)) && namesLanguage(row.text)).map(row => Object.freeze({ ...row }))),
        });
    }

    /**
     * Read-only context of an action: its base copy, with the frozen revision of every collected
     * segment replacing or adding its turn. Nothing written after the base copy is visible.
     * Without `includeHistory` the view holds no previous assistant suggestions (profile_history).
     */
    frozenView(frozen: FrozenSpeech, base: ConversationBase = this.captureBase(frozen.cutoffAt), exclude: ReadonlySet<string> = new Set(),
        includeHistory = true): TranscriptView {
        const cutoff = frozen.cutoffAt;
        const segments = [...frozen.channels.user.segments, ...frozen.channels.interviewer.segments].filter(segment => segment.text.trim() && !exclude.has(segment.key));
        const keys = new Set([...segments.map(segment => segment.key), ...exclude]);
        const items: ContextItem[] = base.items
            .filter(item => item.timestamp <= cutoff && !(item.segmentId && keys.has(item.segmentId)) && (includeHistory || item.role !== 'assistant'))
            .map(item => ({ ...item }));
        for (const segment of segments) {
            items.push({ role: segment.channel === 'user' ? 'user' : 'interviewer', text: segment.text.trim(), timestamp: segment.firstSeenAt, segmentId: segment.key, textSince: segment.updatedAt });
        }
        items.sort((a, b) => a.timestamp - b.timestamp);
        const responses = includeHistory ? base.responses.filter(response => response.timestamp <= cutoff).map(response => ({ ...response })) : [];
        const codingQuestion = { ...base.coding };
        const languageRequest = latestLanguageRequest([...base.languageLines.filter(row => !(row.segmentId && keys.has(row.segmentId))),
            ...items.map(({ role, text, timestamp }) => ({ speaker: role, text, timestamp }))]);
        // From the latest words, as in getContextWithInterim: a new question may continue a sentence that began minutes ago.
        const recent = (lastSeconds = 120) => items.filter(item => (item.textSince ?? item.timestamp) >= cutoff - lastSeconds * 1000).map(item => ({ ...item }));
        const view: TranscriptView = {
            getContext: recent,
            getContextWithInterim: recent,
            getFormattedContext: lastSeconds => this.formatContextItems(recent(lastSeconds)),
            getFormattedContextWithInterim: lastSeconds => this.formatContextItems(recent(lastSeconds)),
            getLastInterimInterviewer: () => null,
            getAssistantResponseHistory: () => responses.map(response => ({ ...response })),
            getLastAssistantMessage: () => responses.at(-1)?.text ?? null,
            getLanguageRequest: () => languageRequest,
            getDetectedCodingQuestion: () => ({ ...codingQuestion }),
        };
        return Object.freeze(view);
    }

    /** Includes the interviewer sentence still open: some providers finalize it only once the next one starts. */
    getLanguageRequest(): LanguageRequest | undefined {
        return latestLanguageRequest(this.lastInterimInterviewer ? [...this.fullTranscript, this.lastInterimInterviewer] : this.fullTranscript);
    }

    private formatContextItems(items: ContextItem[]): string {
        return formatTranscriptItems(items);
    }

    /**
     * Get the last interviewer turn
     */
    getLastInterviewerTurn(): string | null {
        for (let i = this.contextItems.length - 1; i >= 0; i--) {
            if (this.contextItems[i].role === 'interviewer') {
                return this.contextItems[i].text;
            }
        }
        return null;
    }

    // ============================================
    // Session Data Accessors (for MeetingPersistence)
    // ============================================

    /** True when every key is already stored as a final user STT segment (a provisional stand-in does not count). */
    hasFinalUserSegments(keys: readonly string[]): boolean {
        return keys.length > 0 && keys.every(key => !this.provisionalSegments.has(key)
            && this.fullTranscript.some(item => item.speaker === 'user' && item.segmentId === key));
    }

    getFullTranscript(): TranscriptSegment[] {
        return this.fullTranscript;
    }

    getFullUsage(): any[] {
        return this.fullUsage;
    }

    getSessionStartTime(): number {
        return this.sessionStartTime;
    }

    // ============================================
    // Usage Tracking
    // ============================================

    /**
     * Cap usage array with simple eviction (usage doesn't need summarization)
     */
    capUsageArray(): void {
        if (this.fullUsage.length > 500) {
            this.fullUsage = this.fullUsage.slice(-500);
        }
    }

    /**
     * Public method to log usage from external sources (e.g. IPC direct chat)
     */
    logUsage(type: string, question: string, answer: string, generation?: GenerationMetadata, displayQuestion?: string): void {
        this.fullUsage.push({
            type,
            timestamp: Date.now(),
            question,
            // The localized text the user saw in place of `question`, when it differs.
            ...(typeof displayQuestion === 'string' && displayQuestion.trim() ? { displayQuestion } : {}),
            answer,
            ...generation,
        });
    }

    pushUsage(entry: any): void {
        this.fullUsage.push(entry);
        this.capUsageArray();
    }

    // ============================================
    // Interim Transcript Flush
    // ============================================

    /**
     * Force-save any pending interim transcript (called on meeting stop)
     */
    flushInterimTranscript(): void {
        if (this.lastInterimInterviewer) {
            console.log('[SessionTracker] Force-saving pending interim transcript', { length: this.lastInterimInterviewer.text.length });
            const finalSegment = { ...this.lastInterimInterviewer, final: true };
            this.addTranscript(finalSegment);
            this.lastInterimInterviewer = null;
        }
    }

    // ============================================
    // Reset
    // ============================================

    reset(): void {
        this.contextItems = [];
        this.fullTranscript = [];
        this.provisionalSegments.clear();
        this.fullUsage = [];
        this.sessionStartTime = Date.now();
        this.lastAssistantMessage = null;
        this.assistantResponseHistory = [];
        this.heard = this.heardBefore = new Map();
        this.lastInterimInterviewer = null;
        this.detectedCodingQuestion = null;
        this.codingQuestionSource = null;
        this.codingQuestionSetAt = null;
        this.recentInterviewerBuffer = [];
    }

    /**
     * User-facing Reset during a meeting: forget the AI conversation (answers and the coding
     * question they were about) but keep the meeting record — transcript, usage rows, start time,
     * metadata — and the transcript context, so the next answer still sees the live question.
     */
    resetConversation(): void {
        this.contextItems = this.contextItems.filter(item => item.role !== 'assistant');
        this.lastAssistantMessage = null;
        this.assistantResponseHistory = [];
        this.heard = this.heardBefore = new Map();
        this.detectedCodingQuestion = null;
        this.codingQuestionSource = null;
        this.codingQuestionSetAt = null;
    }

    // ============================================
    // Private Helpers
    // ============================================

    mapSpeakerToRole(speaker: string): 'interviewer' | 'user' | 'assistant' {
        if (speaker === 'user') return 'user';
        if (speaker === 'assistant') return 'assistant';
        return 'interviewer'; // system audio = interviewer
    }

    private evictOldEntries(): void {
        const cutoff = Date.now() - (this.contextWindowDuration * 1000);
        // By the latest words: a sentence that stayed open longer than the window is stored only now.
        this.contextItems = this.contextItems.filter(item => (item.textSince ?? item.timestamp) >= cutoff);

        // Safety limit
        if (this.contextItems.length > this.maxContextItems) {
            this.contextItems = this.contextItems.slice(-this.maxContextItems);
        }
    }
}
