import { type ProviderDataScope } from './ProviderRouter';
import type { GenerateContentConfig } from '@google/genai';
import type { LlmProtocol, ReasoningSetting } from '../../src/types/llmTarget';

export type GeneratePart = { text: string } | { inlineData: { mimeType: string; data: string } };
export type GenerateContents = string | readonly (GeneratePart | { role: 'user' | 'model'; parts: readonly GeneratePart[] })[];

/** One physical send. Routing, retries and deadlines belong to the caller. */
export interface GenerateRequest {
  protocol: LlmProtocol;
  purpose: 'answer' | 'structured' | 'summary' | 'compression' | 'compatibility';
  model: string;
  contents: GenerateContents;
  /**
   * The first N turns of `contents` are stable reference material (Local Context) that
   * repeats unchanged across requests. Set only by `attachLocalContext`; adapters that
   * support prompt caching may mark the end of this prefix. Never serialized itself.
   */
  stablePrefixTurns?: number;
  systemInstruction?: string;
  cacheReference?: string;
  maxOutputTokens: number;
  temperature?: number;
  /** Validated for this exact target; serialized as the protocol's own fields, never dropped. */
  reasoning?: ReasoningSetting;
  dataScopes: readonly ProviderDataScope[];
  signal?: AbortSignal;
  stream: boolean;
  /** Main-process compatibility calls may retain already configured SDK options. */
  providerOptions?: Pick<GenerateContentConfig, 'systemInstruction' | 'cachedContent' | 'topP' | 'topK'
    | 'responseMimeType' | 'responseSchema' | 'responseJsonSchema' | 'safetySettings' | 'thinkingConfig'> & {
      outputTokenField?: 'max_tokens' | 'max_completion_tokens'; prompt_cache_key?: string;
      top_p?: number; stop?: string | string[] | null;
      systemBlocks?: Array<{ type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }>;
      /** Messages only: put a cache breakpoint on the last block of `stablePrefixTurns`. */
      cacheStablePrefix?: boolean;
      /** Chat-completions streaming only: ask the provider for a final usage chunk. */
      stream_options?: { include_usage: true };
    };
}

export type GenerateStatus = 'completed' | 'refused' | 'incomplete' | 'empty' | 'cancelled' | 'failed';
export type GenerateEvent =
  | { type: 'delta'; text: string }
  | { type: 'finish'; status: GenerateStatus; finishReason?: string; usage?: unknown; error?: unknown };

/** Internal only: never serialize the underlying provider error into renderer events. */
export class GenerationResultError extends Error {
  constructor(public readonly status: Exclude<GenerateStatus, 'completed' | 'cancelled'>, public readonly partial: boolean) {
    super(`Generation ${status}${partial ? ' after partial output' : ''}`);
    this.name = 'GenerationResultError';
  }
}
