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

/**
 * Chat-completion `provider` values OpenRouter returns (catalogue `provider_name`,
 * 2026-12-05): "Azure" and "Amazon Bedrock". Request slugs are "azure" and
 * "amazon-bedrock". Spaces and underscores compare equal to hyphens.
 * A regional tag such as "amazon-bedrock/global" is the same provider.
 */
const RESPONSE_PROVIDERS = ["azure", "amazon-bedrock"] as const;

export function normalizeResponseProvider(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/-+/g, "-");
}

export function isAllowedResponseProvider(value: string): boolean {
  const name = normalizeResponseProvider(value);
  return RESPONSE_PROVIDERS.some((allowed) => name === allowed || name.startsWith(`${allowed}/`));
}

/**
 * Exact configured id, or that id plus a date only.
 * Catalogue endpoint names on 2026-12-05: `openai/gpt-6-luna-20260922`,
 * `anthropic/claude-haiku-5.5-20261007`. Also `-YYYY-MM-DD`.
 * `openai/gpt-6-luna-pro` and `openai/gpt-6-luna:batch` are different models.
 */
const DATE_SUFFIX = /^-(?:\d{4}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))$/;

export function isAllowedResponseModel(value: string): boolean {
  const id = value.trim().toLowerCase();
  return ASSISTANT_MODELS.some((allowed) => id === allowed || (id.startsWith(allowed) && DATE_SUFFIX.test(id.slice(allowed.length))));
}

/** Provider string from a chat-completion JSON body. A header is not a substitute. */
export function providerFromBody(data: unknown): string | undefined {
  if (!data || typeof data !== "object" || !("provider" in data)) return undefined;
  const provider = (data as { provider: unknown }).provider;
  if (typeof provider !== "string") return undefined;
  const trimmed = provider.trim();
  return trimmed.length > 0 ? provider : undefined;
}
