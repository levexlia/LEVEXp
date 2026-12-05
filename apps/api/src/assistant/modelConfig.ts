/**
 * Assistant model routing.
 *
 * Players are 14–17. Gemini API terms disallow services likely used by
 * people under 18 (https://ai.google.dev/gemini-api/terms), so no Google
 * model or provider is configured here, and nothing reads an env override.
 *
 * Primary: openai/gpt-6-luna on Azure (ZDR, no Safety Retention).
 * Fallback: anthropic/claude-haiku-5.5 on Amazon Bedrock.
 * Checked against the OpenRouter catalogue on 2026-12-05 ($0.10 / $0.50 per 1M tokens).
 */
export const ASSISTANT_PRIMARY_MODEL = "openai/gpt-6-luna";
export const ASSISTANT_FALLBACK_MODEL = "anthropic/claude-haiku-5.5";
/** OpenRouter tries these in order. The primary is also sent as `model`. */
export const ASSISTANT_MODELS = [ASSISTANT_PRIMARY_MODEL, ASSISTANT_FALLBACK_MODEL] as const;

/**
 * Luna's default effort is medium. Without `none` it can spend max_tokens on
 * reasoning and return an empty `content`.
 */
export const ASSISTANT_REASONING = { effort: "none" } as const;

/**
 * `only` is the allow-list. Azure serves Luna; Amazon Bedrock serves Haiku.
 * zdr and data_collection deny drop endpoints that retain or train on prompts.
 */
export const ASSISTANT_PROVIDER = {
  only: ["azure", "amazon-bedrock"],
  zdr: true,
  data_collection: "deny",
  allow_fallbacks: true,
} as const;

/** True for a Gemini id or any `google/…` model slug. */
export function isGoogleModelId(id: string): boolean {
  const value = id.trim().toLowerCase();
  return value.startsWith("google/") || value.includes("gemini");
}

/** True for Google AI Studio, Vertex, or any other `google…` provider slug. */
export function isGoogleProviderSlug(id: string): boolean {
  return id.trim().toLowerCase().includes("google");
}
