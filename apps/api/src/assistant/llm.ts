import {
  ASSISTANT_MODELS,
  ASSISTANT_PRIMARY_MODEL,
  ASSISTANT_PROVIDER,
  ASSISTANT_REASONING,
  isAllowedResponseModel,
  isAllowedResponseProvider,
  isGoogleModelId,
  isGoogleProviderSlug,
  providerFromBody,
} from "./modelConfig.js";

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const DEFAULT_MAX_TOKENS = 400;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const MAX_REPLY_CHARS = 2000;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatResult {
  text: string;
  /** Model id OpenRouter says served the reply, or "unknown". */
  model: string;
  /** Provider OpenRouter says served the reply, or "unknown". */
  provider: string;
}

export class LlmTimeout extends Error {
  constructor() {
    super("llm timeout");
    this.name = "LlmTimeout";
  }
}

export interface ServedRoute {
  model: string;
  provider: string;
}

export class LlmFailed extends Error {
  /** Only a status code or a short reason. Never the key, never the upstream body. */
  constructor(readonly reason: string, readonly served?: ServedRoute) {
    super(`llm failed: ${reason}`);
    this.name = "LlmFailed";
  }
}

export interface LlmOptions {
  apiKey: string;
  maxTokens: number;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

interface CompletionPayload {
  model?: unknown;
  provider?: unknown;
  choices?: Array<{ message?: { content?: unknown } }>;
  error?: { message?: unknown };
}

/** Labels safe to log: a model id or provider name, never a prompt or a key. */
export function publicRoutingLabel(value: unknown, secret?: string): string {
  if (typeof value !== "string") return "unknown";
  const id = value.trim();
  if (id.length < 1 || id.length > 80) return "unknown";
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._:/-]*$/.test(id)) return "unknown";
  if (secret && secret.length > 0 && id.includes(secret)) return "unknown";
  if (/sk-or-/i.test(id) || /^bearer\s/i.test(id)) return "unknown";
  return id;
}

function assertSafeRouting(): void {
  const models = [ASSISTANT_PRIMARY_MODEL, ...ASSISTANT_MODELS];
  if (models.some(isGoogleModelId) || ASSISTANT_PROVIDER.only.some(isGoogleProviderSlug)) {
    throw new LlmFailed("refusing google routing");
  }
}

function partText(part: unknown): string {
  if (typeof part === "string") return part;
  if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
  return "";
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content.map(partText).join("").trim();
}

/**
 * Probe success is only the expected routing refusal: HTTP 404, or another
 * 4xx whose message says no provider or endpoint matched. Any 5xx is a failure.
 */
export function isExpectedRoutingRefusal(status: number, errorMessage: string): boolean {
  if (status >= 500 || status < 400) return false;
  if (status === 404) return true;
  return /no allowed providers|no endpoints/i.test(errorMessage);
}

/** Classify a non-OK response without keeping the upstream body. */
async function failureReason(response: Response): Promise<string> {
  let routing = response.status === 404;
  try {
    const data = (await response.json()) as CompletionPayload;
    const message = typeof data.error?.message === "string" ? data.error.message : "";
    if (/provider|endpoint|rout|data policy|zdr|no allowed/i.test(message)) routing = true;
  } catch {
    // Non-JSON errors stay a status. The body is not part of the reason.
  }
  return routing ? "routing" : `status ${response.status}`;
}

/**
 * Body the API sends. No `user`, metadata, or other player identity.
 * The script uses the same object. Messages are the caller's; this function adds none.
 */
export function assistantRequestBody(messages: ChatMessage[], maxTokens: number) {
  assertSafeRouting();
  return {
    model: ASSISTANT_PRIMARY_MODEL,
    models: [...ASSISTANT_MODELS],
    messages,
    max_tokens: maxTokens,
    reasoning: { ...ASSISTANT_REASONING },
    provider: { ...ASSISTANT_PROVIDER, only: [...ASSISTANT_PROVIDER.only] },
  };
}

/** One OpenAI-compatible chat completion through OpenRouter. */
export async function chatCompletion(messages: ChatMessage[], opts: LlmOptions): Promise<ChatResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  let response: Response;
  try {
    response = await (opts.fetchImpl ?? fetch)(OPENROUTER_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${opts.apiKey}`,
        "content-type": "application/json",
        // App name only. Not the player.
        "x-title": "LEVEX",
      },
      body: JSON.stringify(assistantRequestBody(messages, opts.maxTokens)),
      signal: controller.signal,
    });
    if (!response.ok) throw new LlmFailed(await failureReason(response));
    const data = (await response.json()) as CompletionPayload;
    const model = publicRoutingLabel(data.model, opts.apiKey);
    const rawProvider = providerFromBody(data);
    const provider = publicRoutingLabel(rawProvider, opts.apiKey);
    const rawModel = typeof data.model === "string" ? data.model : "";
    if (!rawProvider || !isAllowedResponseProvider(rawProvider) || !isAllowedResponseModel(rawModel)) {
      throw new LlmFailed(
        rawProvider && isAllowedResponseProvider(rawProvider) ? "disallowed model" : "disallowed provider",
        { model, provider },
      );
    }
    const text = messageText(data.choices?.[0]?.message?.content);
    if (!text) throw new LlmFailed("empty reply", { model, provider });
    const visible = text.length > MAX_REPLY_CHARS ? `${text.slice(0, MAX_REPLY_CHARS - 1)}…` : text;
    return { text: visible, model, provider };
  } catch (err) {
    if (controller.signal.aborted) throw new LlmTimeout();
    if (err instanceof LlmFailed) throw err;
    throw new LlmFailed(err instanceof Error ? err.name : "network");
  } finally {
    clearTimeout(timer);
  }
}
