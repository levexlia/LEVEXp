import {
  ASSISTANT_MODELS,
  ASSISTANT_PRIMARY_MODEL,
  ASSISTANT_PROVIDER,
  ASSISTANT_REASONING,
  isGoogleModelId,
  isGoogleProviderSlug,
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

export class LlmFailed extends Error {
  /** Only a status code or a short reason. Never the key, never the upstream body. */
  constructor(readonly reason: string) {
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

function messageText(content: unknown): string {
  if (typeof content !== "string") return "";
  return content.trim();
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

/** One OpenAI-compatible chat completion through OpenRouter. */
export async function chatCompletion(messages: ChatMessage[], opts: LlmOptions): Promise<ChatResult> {
  assertSafeRouting();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  let response: Response;
  try {
    response = await (opts.fetchImpl ?? fetch)(OPENROUTER_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${opts.apiKey}`,
        "content-type": "application/json",
        "x-title": "LEVEX",
      },
      body: JSON.stringify({
        model: ASSISTANT_PRIMARY_MODEL,
        models: [...ASSISTANT_MODELS],
        messages,
        max_tokens: opts.maxTokens,
        reasoning: { ...ASSISTANT_REASONING },
        provider: { ...ASSISTANT_PROVIDER, only: [...ASSISTANT_PROVIDER.only] },
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new LlmFailed(await failureReason(response));
    const data = (await response.json()) as CompletionPayload;
    const text = messageText(data.choices?.[0]?.message?.content);
    if (!text) throw new LlmFailed("empty reply");
    const visible = text.length > MAX_REPLY_CHARS ? `${text.slice(0, MAX_REPLY_CHARS - 1)}…` : text;
    const headerProvider = response.headers.get("x-openrouter-provider");
    return {
      text: visible,
      model: publicRoutingLabel(data.model, opts.apiKey),
      provider: publicRoutingLabel(data.provider ?? headerProvider, opts.apiKey),
    };
  } catch (err) {
    if (controller.signal.aborted) throw new LlmTimeout();
    if (err instanceof LlmFailed) throw err;
    throw new LlmFailed(err instanceof Error ? err.name : "network");
  } finally {
    clearTimeout(timer);
  }
}
