/**
 * Prompt-cache counters of one send, in one shape for every provider.
 * `inputTokens` is always the whole prompt, cached part included.
 */
export interface CacheUsage {
  inputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

const count = (value: unknown): number | undefined => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
const sum = (...values: Array<number | undefined>): number | undefined =>
  values.some(value => value !== undefined) ? values.reduce<number>((total, value) => total + (value ?? 0), 0) : undefined;

function compact(usage: CacheUsage): CacheUsage | undefined {
  const result: CacheUsage = {};
  for (const key of ['inputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const) if (usage[key] !== undefined) result[key] = usage[key];
  return Object.keys(result).length ? result : undefined;
}

/** Normalizes a finish event's provider usage; returns undefined for a shape it does not recognize. */
export function normalizeCacheUsage(usage: unknown): CacheUsage | undefined {
  if (!usage || typeof usage !== 'object') return undefined;
  const raw = usage as Record<string, any>;
  // Gemini: the usageMetadata object itself, or a response that carries it.
  const gemini = raw.usageMetadata && typeof raw.usageMetadata === 'object' ? raw.usageMetadata : raw;
  if (count(gemini.promptTokenCount) !== undefined || count(gemini.cachedContentTokenCount) !== undefined) {
    return compact({ inputTokens: count(gemini.promptTokenCount), cacheReadTokens: count(gemini.cachedContentTokenCount) });
  }
  // DeepSeek reports hit and miss separately, and may also carry OpenAI's prompt_tokens; hit + miss wins.
  const hit = count(raw.prompt_cache_hit_tokens), miss = count(raw.prompt_cache_miss_tokens);
  if (hit !== undefined || miss !== undefined) {
    return compact({ inputTokens: hit !== undefined && miss !== undefined ? hit + miss : count(raw.prompt_tokens), cacheReadTokens: hit });
  }
  // OpenAI chat-completions.
  if (count(raw.prompt_tokens) !== undefined) {
    return compact({ inputTokens: count(raw.prompt_tokens), cacheReadTokens: count(raw.prompt_tokens_details?.cached_tokens) });
  }
  // OpenAI responses: input_tokens already includes the cached part.
  if (raw.input_tokens_details && typeof raw.input_tokens_details === 'object') {
    return compact({ inputTokens: count(raw.input_tokens), cacheReadTokens: count(raw.input_tokens_details.cached_tokens) });
  }
  // Claude messages: input_tokens excludes cache reads and writes, so the whole prompt is their sum.
  const read = count(raw.cache_read_input_tokens), write = count(raw.cache_creation_input_tokens), input = count(raw.input_tokens);
  if (read !== undefined || write !== undefined || input !== undefined) {
    return compact({ inputTokens: sum(input, read, write), cacheReadTokens: read, cacheWriteTokens: write });
  }
  return undefined;
}

/** One log line: provider, model and counters only — never content, Local Context or keys. */
export function formatCacheUsage(provider: string, model: string, usage: CacheUsage): string {
  const field = (name: string, value: number | undefined) => value === undefined ? '' : ` ${name}=${value}`;
  return `[LLMUsage] provider=${provider} model=${model}${field('input', usage.inputTokens)}`
    + `${field('cacheRead', usage.cacheReadTokens)}${field('cacheWrite', usage.cacheWriteTokens)}`;
}
