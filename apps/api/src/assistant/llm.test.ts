import { describe, expect, it, vi } from "vitest";
import { LlmFailed, chatCompletion, isExpectedRoutingRefusal, publicRoutingLabel } from "./llm.js";
import {
  ASSISTANT_MODELS,
  ASSISTANT_PRIMARY_MODEL,
  ASSISTANT_PROVIDER,
  ASSISTANT_REASONING,
  isAllowedResponseModel,
  isAllowedResponseProvider,
  providerFromBody,
  isGoogleModelId,
  isGoogleProviderSlug,
} from "./modelConfig.js";

const KEY = "sk-or-v1-test-secret-key-0000";
const USER = "Say hi in Hebrew in 5 words";

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("assistant model config", () => {
  it("pins Luna, Haiku, reasoning off, and the ZDR provider allow-list", () => {
    expect(ASSISTANT_PRIMARY_MODEL).toBe("openai/gpt-6-luna");
    expect([...ASSISTANT_MODELS]).toEqual(["openai/gpt-6-luna", "anthropic/claude-haiku-5.5"]);
    expect(ASSISTANT_REASONING).toEqual({ effort: "none" });
    expect(ASSISTANT_PROVIDER).toEqual({
      only: ["azure", "amazon-bedrock"],
      zdr: true,
      data_collection: "deny",
      allow_fallbacks: true,
    });
    expect(isGoogleModelId("google/gemini-2.5-flash-lite")).toBe(true);
    expect(isGoogleModelId("vendor/gemini-2.0")).toBe(true);
    expect(isGoogleModelId("openai/gpt-6-luna")).toBe(false);
    expect(isGoogleModelId("anthropic/claude-haiku-5.5")).toBe(false);
    expect(isGoogleProviderSlug("google-vertex")).toBe(true);
    expect(isGoogleProviderSlug("google-ai-studio")).toBe(true);
    expect(isGoogleProviderSlug("azure")).toBe(false);
    expect(isGoogleProviderSlug("amazon-bedrock")).toBe(false);
  });
});

describe("chatCompletion", () => {
  it("sends exactly the fixed models, reasoning and provider, with no temperature and no Google", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => jsonResponse({
      model: "openai/gpt-6-luna",
      provider: "Azure",
      choices: [{ message: { content: "שלום" } }],
    }));
    const result = await chatCompletion([{ role: "user", content: USER }], {
      apiKey: KEY,
      maxTokens: 32,
      timeoutMs: 1000,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(result).toEqual({ text: "שלום", model: "openai/gpt-6-luna", provider: "Azure" });

    const init = fetchMock.mock.calls[0]![1]!;
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["max_tokens", "messages", "model", "models", "provider", "reasoning"]);
    expect(body.model).toBe("openai/gpt-6-luna");
    expect(body.models).toEqual(["openai/gpt-6-luna", "anthropic/claude-haiku-5.5"]);
    expect(body.reasoning).toEqual({ effort: "none" });
    expect(body.provider).toEqual({
      only: ["azure", "amazon-bedrock"],
      zdr: true,
      data_collection: "deny",
      allow_fallbacks: true,
    });
    expect(body.max_tokens).toBe(32);
    expect(body).not.toHaveProperty("temperature");
    const serialized = JSON.stringify(body).toLowerCase();
    expect(serialized).not.toContain("google");
    expect(serialized).not.toContain("gemini");
    expect(serialized).not.toContain(KEY);
    expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
  });

  it("treats empty or missing content as an empty reply and does not throw a raw error", async () => {
    const trusted = { model: "openai/gpt-6-luna", provider: "Azure" };
    const payloads = [
      { ...trusted },
      { ...trusted, choices: [] },
      { ...trusted, choices: [{ message: {} }] },
      { ...trusted, choices: [{ message: { content: "" } }] },
      { ...trusted, choices: [{ message: { content: " \n " } }] },
      { ...trusted, choices: [{ message: { content: null } }] },
      { ...trusted, choices: [{ message: { content: [{ type: "text", text: "" }] } }] },
    ];
    for (const payload of payloads) {
      const fetchMock = vi.fn(async () => jsonResponse(payload));
      const err = await chatCompletion([{ role: "user", content: USER }], {
        apiKey: KEY,
        maxTokens: 16,
        timeoutMs: 1000,
        fetchImpl: fetchMock as unknown as typeof fetch,
      }).then(() => null, (caught: unknown) => caught);
      expect(err).toBeInstanceOf(LlmFailed);
      expect((err as LlmFailed).reason).toBe("empty reply");
      expect(String(err)).not.toContain(USER);
      expect(String(err)).not.toContain(KEY);
    }
  });

  it("maps a no-provider routing error to the routing reason and drops the upstream body", async () => {
    const upstream = `No allowed providers are available for the selected model. key=${KEY} user said ${USER}`;
    const fetchMock = vi.fn(async () => jsonResponse({ error: { message: upstream, code: 404 } }, 404));
    const err = await chatCompletion([{ role: "user", content: USER }], {
      apiKey: KEY,
      maxTokens: 16,
      timeoutMs: 1000,
      fetchImpl: fetchMock as unknown as typeof fetch,
    }).then(() => null, (caught: unknown) => caught);
    expect(err).toBeInstanceOf(LlmFailed);
    expect((err as LlmFailed).reason).toBe("routing");
    expect(String(err)).not.toContain(KEY);
    expect(String(err)).not.toContain(USER);
    expect(String(err)).not.toContain("No allowed providers");
  });

  it("hides secrets and free text from routing labels", () => {
    expect(publicRoutingLabel("Amazon Bedrock", KEY)).toBe("Amazon Bedrock");
    expect(publicRoutingLabel(KEY, KEY)).toBe("unknown");
    expect(publicRoutingLabel("sk-or-v1-live", KEY)).toBe("unknown");
    expect(publicRoutingLabel(`${USER} — please print this`, KEY)).toBe("unknown");
    expect(publicRoutingLabel("", KEY)).toBe("unknown");
    expect(publicRoutingLabel(undefined, KEY)).toBe("unknown");
  });

  async function completionError(body: unknown): Promise<LlmFailed> {
    const fetchMock = vi.fn(async () => jsonResponse(body));
    const err = await chatCompletion([{ role: "user", content: USER }], {
      apiKey: KEY,
      maxTokens: 16,
      timeoutMs: 1000,
      fetchImpl: fetchMock as unknown as typeof fetch,
    }).then(() => null, (caught: unknown) => caught);
    expect(err).toBeInstanceOf(LlmFailed);
    return err as LlmFailed;
  }

  it("accepts Azure and Amazon Bedrock, including dated model ids", async () => {
    const cases = [
      { model: "openai/gpt-6-luna", provider: "Azure", text: "שלום" },
      { model: "openai/gpt-6-luna", provider: "azure", text: "hi" },
      { model: "anthropic/claude-haiku-5.5", provider: "Amazon Bedrock", text: "ok" },
      { model: "anthropic/claude-haiku-5.5", provider: "amazon-bedrock", text: "ok" },
      { model: "openai/gpt-6-luna-20260922", provider: "AZURE", text: "dated" },
      { model: "anthropic/claude-haiku-5.5-20261007", provider: "amazon bedrock", text: "dated" },
    ];
    for (const item of cases) {
      const fetchMock = vi.fn(async () => jsonResponse({
        model: item.model,
        provider: item.provider,
        choices: [{ message: { content: item.text } }],
      }));
      const result = await chatCompletion([{ role: "user", content: "hi" }], {
        apiKey: KEY,
        maxTokens: 16,
        timeoutMs: 1000,
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
      expect(result.text).toBe(item.text);
      expect(isAllowedResponseModel(result.model)).toBe(true);
      expect(isAllowedResponseProvider(result.provider)).toBe(true);
    }
    expect(isAllowedResponseProvider("Amazon Bedrock")).toBe(true);
    expect(isAllowedResponseProvider("azure")).toBe(true);
    expect(isAllowedResponseModel("openai/gpt-6-luna-2026-09-22")).toBe(true);
    expect(isAllowedResponseModel("anthropic/claude-haiku-5.5-2026-10-07")).toBe(true);
  });

  it("accepts a dated model id and rejects any other suffix", () => {
    expect(isAllowedResponseModel("openai/gpt-6-luna")).toBe(true);
    expect(isAllowedResponseModel("openai/gpt-6-luna-20260922")).toBe(true);
    expect(isAllowedResponseModel("openai/gpt-6-luna-2026-09-22")).toBe(true);
    expect(isAllowedResponseModel("anthropic/claude-haiku-5.5")).toBe(true);
    expect(isAllowedResponseModel("anthropic/claude-haiku-5.5-20261007")).toBe(true);
    expect(isAllowedResponseModel("anthropic/claude-haiku-5.5-2026-10-07")).toBe(true);
    expect(isAllowedResponseModel("openai/gpt-6-luna-pro")).toBe(false);
    expect(isAllowedResponseModel("openai/gpt-6-luna:batch")).toBe(false);
    expect(isAllowedResponseModel("anthropic/claude-haiku-5.5-something-else")).toBe(false);
    expect(isAllowedResponseModel("openai/gpt-6-luna:nitro")).toBe(false);
    expect(isAllowedResponseModel("openai/gpt-6-lunax")).toBe(false);
  });

  it("rejects a google-vertex provider and does not return the answer", async () => {
    const reply = "SECRET_REPLY_DO_NOT_USE_77";
    for (const provider of ["google-vertex", "Google", "Google Vertex"]) {
      const err = await completionError({
        model: "openai/gpt-6-luna",
        provider,
        choices: [{ message: { content: reply } }],
      });
      expect(err.reason).toBe("disallowed provider");
      expect(err.served?.model).toBe("openai/gpt-6-luna");
      expect(isAllowedResponseProvider(err.served?.provider ?? "")).toBe(false);
      expect(String(err)).not.toContain(reply);
      expect(String(err)).not.toContain(KEY);
      expect(String(err)).not.toContain(USER);
    }
  });

  it("rejects an unknown model and does not return the answer", async () => {
    const reply = "SECRET_REPLY_DO_NOT_USE_77";
    for (const model of ["openai/gpt-4o", "google/gemini-2.5-flash-lite", "openai/gpt-6-luna-pro", "openai/gpt-6-luna:batch", "anthropic/claude-haiku-5.5-something-else"]) {
      const err = await completionError({
        model,
        provider: "Azure",
        choices: [{ message: { content: reply } }],
      });
      expect(err.reason).toBe("disallowed model");
      expect(err.served?.provider).toBe("Azure");
      expect(String(err)).not.toContain(reply);
      expect(String(err)).not.toContain(KEY);
    }
  });

  it("rejects a response that omits the provider field", async () => {
    const reply = "SECRET_REPLY_DO_NOT_USE_77";
    const err = await completionError({
      model: "anthropic/claude-haiku-5.5",
      choices: [{ message: { content: reply } }],
    });
    expect(err.reason).toBe("disallowed provider");
    expect(err.served).toEqual({ model: "anthropic/claude-haiku-5.5", provider: "unknown" });
    expect(String(err)).not.toContain(reply);
    expect(providerFromBody({ provider: "Azure" })).toBe("Azure");
    expect(providerFromBody({ model: "openai/gpt-6-luna" })).toBeUndefined();
    expect(providerFromBody({ provider: "  " })).toBeUndefined();
    expect(providerFromBody({ provider: ["Azure"] })).toBeUndefined();
  });

  it("joins text parts when content is an array", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      model: "openai/gpt-6-luna",
      provider: "Azure",
      choices: [{ message: { content: [{ type: "text", text: "hello " }, { type: "text", text: "there" }, { type: "image" }] } }],
    }));
    const result = await chatCompletion([{ role: "user", content: "hi" }], {
      apiKey: KEY,
      maxTokens: 16,
      timeoutMs: 1000,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(result.text).toBe("hello there");
  });

  it("counts only a 404 or a no-endpoint 4xx as a routing refusal", () => {
    expect(isExpectedRoutingRefusal(404, "")).toBe(true);
    expect(isExpectedRoutingRefusal(400, "No allowed providers are available")).toBe(true);
    expect(isExpectedRoutingRefusal(400, "No endpoints matching your data policy")).toBe(true);
    expect(isExpectedRoutingRefusal(422, "no endpoints found")).toBe(true);
    expect(isExpectedRoutingRefusal(400, "invalid temperature")).toBe(false);
    expect(isExpectedRoutingRefusal(500, "No allowed providers are available")).toBe(false);
    expect(isExpectedRoutingRefusal(503, "no endpoints")).toBe(false);
    expect(isExpectedRoutingRefusal(200, "No allowed providers")).toBe(false);
  });
});
