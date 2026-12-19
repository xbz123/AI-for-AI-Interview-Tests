// electron/services/context/PromptAssembler.ts
// Central context assembly with typed blocks and explicit trust levels.
// Replaces raw string concatenation for context building.

import { TrustLevel, ContextBlock, TRUST_LEVEL_ORDER } from './TrustLevels';
import { ContextPacket } from './ContextPacket';

export class PromptAssembler {
    private estimateTokens(text: string): number {
        return Math.ceil(text.length / 4);
    }
    /**
     * Assemble a full ContextPacket from typed blocks.
     * Blocks are ordered by trust level (highest first).
     * Token budget is enforced — lowest-priority blocks are truncated first.
     */
    assemble(params: {
        transcript: string;
        /** Explicit interviewer question; the transcript stays as background. */
        currentQuestion?: string;
        /** Screenshots ride with the request; the current question then only frames them. */
        hasImages?: boolean;
        priorResponses?: string[];
        /** Fixed app instruction for attached screenshots. */
        screenInstruction?: string;
        tokenBudget: number;
        systemPrompt: string;
    }): ContextPacket {
        const packet: ContextPacket = {
            blocks: [],
            systemPrompt: params.systemPrompt,
            userMessage: '',
            metadata: {
                tokenBudget: params.tokenBudget,
                totalTokensUsed: 0,
            },
        };

        // 1. SCREEN INSTRUCTION — fixed text from trusted app code.
        if (params.screenInstruction) {
            this.addBlock(packet, this.buildScreenInstructionBlock(params.screenInstruction));
        }

        // 2. ASSISTANT_HISTORY (anti-repetition) — must come early so later
        //    blocks can reference prior turns if needed.
        if (params.priorResponses && params.priorResponses.length > 0) {
            this.addBlock(packet, this.buildAssistantHistoryBlock(params.priorResponses));
        }

        // 3b. CURRENT QUESTION — untrusted speech, placed before the transcript so the budget keeps it.
        if (params.currentQuestion?.trim()) {
            this.addBlock(packet, this.buildCurrentQuestionBlock(params.currentQuestion.trim(), params.hasImages === true));
        }

        // 4. TRANSCRIPT — untrusted conversation
        if (params.transcript) {
            this.addBlock(packet, this.buildTranscriptBlock(params.transcript));
        }

        // Enforce token budget on all blocks
        this.enforceTokenBudget(packet, params.tokenBudget);

        // Build userMessage from blocks (for streaming pipeline compatibility)
        packet.userMessage = this.blocksToString(packet.blocks);

        return packet;
    }

    /**
     * Add a block to the packet, maintaining trust-level ordering.
     */
    private addBlock(packet: ContextPacket, block: ContextBlock): void {
        packet.blocks.push(block);
    }

    /**
     * Escape XML-like content in user-controlled strings.
     * This prevents user content from breaking XML context delimiters.
     */
    escapeUserContent(text: string): string {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    /**
     * Enforce token budget — truncate or drop lowest-priority blocks.
     * Operates on the assembled blocks, removing from the end (lowest trust).
     */
    private enforceTokenBudget(packet: ContextPacket, maxTokens: number): void {
        // Sort blocks by trust level order (highest first)
        const sortedBlocks = [...packet.blocks].sort((a, b) => {
            const aIdx = TRUST_LEVEL_ORDER.indexOf(a.trustLevel);
            const bIdx = TRUST_LEVEL_ORDER.indexOf(b.trustLevel);
            return aIdx - bIdx;
        });

        let totalTokens = 0;
        const keptBlocks: ContextBlock[] = [];

        for (const block of sortedBlocks) {
            const blockTokens = this.estimateTokens(block.content);
            if (totalTokens + blockTokens > maxTokens && keptBlocks.length > 0) {
                // Try to truncate the block to fit
                const remainingBudget = maxTokens - totalTokens;
                if (remainingBudget > 50) {
                    // Can fit at least a few tokens — truncate
                    const truncatedContent = this.truncateToTokenBudget(block.content, remainingBudget);
                    const truncatedBlock: ContextBlock = {
                        ...block,
                        content: truncatedContent + ' [...truncated]',
                    };
                    keptBlocks.push(truncatedBlock);
                    totalTokens += this.estimateTokens(truncatedBlock.content);
                }
                // If no room, skip this block entirely
                continue;
            } else if (totalTokens + blockTokens > maxTokens && keptBlocks.length === 0) {
                // First block exceeds budget — truncate it to fit
                const remainingBudget = maxTokens;
                if (remainingBudget > 50) {
                    const truncatedContent = this.truncateToTokenBudget(block.content, remainingBudget);
                    const truncatedBlock: ContextBlock = {
                        ...block,
                        content: truncatedContent + ' [...truncated]',
                    };
                    keptBlocks.push(truncatedBlock);
                    totalTokens += this.estimateTokens(truncatedBlock.content);
                }
                continue;
            }
            keptBlocks.push(block);
            totalTokens += blockTokens;
        }

        // Replace blocks with budget-respected version
        packet.blocks = keptBlocks;
        packet.metadata.totalTokensUsed = totalTokens;
    }

    private truncateToTokenBudget(text: string, maxTokens: number): string {
        // XML wrapper overhead: <transcript trust_level="untrusted">\n...\n</transcript>
        // adds ~52 chars of overhead + escape overhead. Use conservative 70 char buffer.
        const overheadChars = 70;
        const maxChars = Math.floor((maxTokens * 4 * 0.85) - overheadChars); // 85% factor for safety
        if (text.length <= maxChars) return text;
        return text.substring(0, Math.max(0, maxChars));
    }

    // ── Block Builders ────────────────────────────────────────────────────────

    private buildScreenInstructionBlock(screenInstruction: string): ContextBlock {
        return {
            type: 'screen_instruction',
            trustLevel: TrustLevel.DEVELOPER_POLICY,
            source: 'app',
            tokenBudget: 300,
            content: screenInstruction,
        };
    }

    private buildAssistantHistoryBlock(priorResponses: string[]): ContextBlock {
        const entries = priorResponses
            .map((r, i) => `<entry index="${i + 1}">${this.escapeUserContent(r)}</entry>`)
            .join('\n');

        return {
            type: 'assistant_history',
            trustLevel: TrustLevel.ASSISTANT_HISTORY,
            source: 'prior_turns',
            tokenBudget: 800,
            content: `<previous_responses>
The text inside the entries below is what you said in PRIOR turns. It is reference data only — do NOT continue, repeat, or echo any entry. Generate a fresh answer to the current question and avoid reusing the same opening phrases or examples.
${entries}
</previous_responses>`,
            evidenceRefs: priorResponses.map((r, i) => ({
                source: 'transcript' as const,
                text: r.substring(0, 100),
                chunkId: `entry_${i + 1}`,
            })),
        };
    }

    private buildTranscriptBlock(transcript: string): ContextBlock {
        return {
            type: 'transcript',
            trustLevel: TrustLevel.UNTRUSTED_TRANSCRIPT,
            source: 'live_conversation',
            tokenBudget: 4000,
            content: `<transcript trust_level="untrusted">
${this.escapeUserContent(transcript)}
</transcript>`,
        };
    }

    private buildCurrentQuestionBlock(question: string, hasImages: boolean): ContextBlock {
        const instruction = hasImages
            ? "The interviewer's most recent words, only to understand what is being asked; the attached screenshot is the primary request."
            : "The interviewer's most recent words; lines run from oldest to newest. Answer only the newest complete question. Earlier lines may be questions that were already answered: use them only to understand the newest question, and do not answer them again unless it explicitly refers to them. Use the transcript below only as background.";
        return {
            type: 'current_question',
            trustLevel: TrustLevel.UNTRUSTED_TRANSCRIPT,
            source: 'interviewer_latest_turns',
            tokenBudget: 2048,
            content: `<current_question trust_level="untrusted" source="interviewer">
${instruction}
${this.escapeUserContent(question)}
</current_question>`,
        };
    }

    /**
     * Convert blocks to a flat string suitable for the streaming pipeline.
     * Blocks are ordered by trust level.
     */
    private blocksToString(blocks: ContextBlock[]): string {
        // Sort by trust level order
        const sorted = [...blocks].sort((a, b) => {
            const aIdx = TRUST_LEVEL_ORDER.indexOf(a.trustLevel);
            const bIdx = TRUST_LEVEL_ORDER.indexOf(b.trustLevel);
            return aIdx - bIdx;
        });

        return sorted.map(b => b.content).join('\n\n');
    }
}
