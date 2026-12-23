// electron/services/context/PromptAssembler.ts
// Central context assembly with typed blocks and explicit trust levels.
// Replaces raw string concatenation for context building.

import { TrustLevel, ContextBlock } from './TrustLevels';
import { ContextPacket } from './ContextPacket';

export class PromptAssembler {
    private estimateTokens(text: string): number {
        return Math.ceil(text.length / 4);
    }
    /**
     * Assemble a full ContextPacket from typed blocks, highest trust first and the question last.
     * Over the token budget only the transcript is shortened, from its oldest line; the screen
     * instruction and the question are always whole.
     */
    assemble(params: {
        transcript: string;
        /** Explicit interviewer question; the transcript stays as background. */
        currentQuestion?: string;
        /** Screenshots ride with the request; the current question then only frames them. */
        hasImages?: boolean;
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

        // Fixed text from trusted app code, then the untrusted conversation and question.
        const screen = params.screenInstruction ? this.buildScreenInstructionBlock(params.screenInstruction) : undefined;
        const question = params.currentQuestion?.trim()
            ? this.buildCurrentQuestionBlock(params.currentQuestion.trim(), params.hasImages === true) : undefined;
        const transcript = this.fitTranscript(params.transcript,
            params.tokenBudget - this.estimateTokens(screen?.content ?? '') - this.estimateTokens(question?.content ?? ''));
        packet.blocks = [screen, transcript, question].filter((block): block is ContextBlock => !!block);
        packet.metadata.totalTokensUsed = packet.blocks.reduce((sum, block) => sum + this.estimateTokens(block.content), 0);

        // Build userMessage from blocks (for streaming pipeline compatibility)
        packet.userMessage = packet.blocks.map(block => block.content).join('\n\n');

        return packet;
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

    /** The transcript block with the newest lines that fit; a single line too long keeps its end. */
    private fitTranscript(transcript: string, maxTokens: number): ContextBlock | undefined {
        if (!transcript) return undefined;
        const whole = this.buildTranscriptBlock(transcript);
        if (this.estimateTokens(whole.content) <= maxTokens) return whole;
        const lines = transcript.split('\n');
        while (lines.length > 1) {
            lines.shift();
            const block = this.buildTranscriptBlock(lines.join('\n'));
            if (this.estimateTokens(block.content) <= maxTokens) return block;
        }
        for (let text = lines[0]; text.length > 200;) {
            text = text.slice(Math.ceil(text.length / 4));
            const block = this.buildTranscriptBlock(text);
            if (this.estimateTokens(block.content) <= maxTokens) return block;
        }
        return undefined;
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
            : "The interviewer's latest words, oldest first. Answer only the newest complete question; the transcript is background, for what that question refers to.";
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
}
