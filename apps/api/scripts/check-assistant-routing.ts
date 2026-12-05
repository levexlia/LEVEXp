/**
 * Staging check for assistant routing.
 *
 * Reads OPENROUTER_API_KEY from the environment. Sends five short requests
 * through chatCompletion (the same body the API sends) and one probe that
 * asks OpenRouter for google-vertex only. Prints PASS or FAIL per check,
 * then SUMMARY PASS or SUMMARY FAIL. Model and provider only: never the key,
 * and at most 50 characters of an error.
 *
 *   OPENROUTER_API_KEY=… npx tsx apps/api/scripts/check-assistant-routing.ts
 *
 * Exit 0: five replies whose model and provider are both allowed, and the
 * google-vertex probe was the expected routing refusal (HTTP 404, or another
 * 4xx that says no provider or endpoint matched). A 5xx is not a pass.
 * Provider is read from the JSON body only. A missing body field fails the
 * check even if a response header names a provider.
 * Exit 1: any check failed.
 * Exit 2: no key was set, so nothing was sent.
 */
import { assistantRequestBody, isExpectedRoutingRefusal, OPENROUTER_URL, publicRoutingLabel } from "../src/assistant/llm.js";
import { ASSISTANT_PRIMARY_MODEL, isAllowedResponseModel, isAllowedResponseProvider, providerFromBody } from "../src/assistant/modelConfig.js";

const PROMPTS = [
  "Say hi in Hebrew in 5 words",
  "Reply with the single word hello.",
  "Name one color in one word.",
  "Reply with the word ok.",
  "Count from one to three.",
];

const key = process.env.OPENROUTER_API_KEY?.trim() ?? "";
const results: boolean[] = [];

function clip(text: string): string {
  const hidden = key ? text.split(key).join("[redacted]") : text;
  return hidden.slice(0, 50);
}

function emit(record: Record<string, unknown>): void {
  const line = JSON.stringify(record);
  if (key && line.includes(key)) {
    console.log(JSON.stringify({ result: "FAIL", error: "suppressed output that contained the key" }));
    results.push(false);
    return;
  }
  console.log(line);
}

function record(pass: boolean, detail: Record<string, unknown>): void {
  results.push(pass);
  emit({ result: pass ? "PASS" : "FAIL", ...detail });
}

async function probeGoogleVertex(): Promise<void> {
  const response = await fetch(OPENROUTER_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      "x-title": "LEVEX",
    },
    body: JSON.stringify({
      model: ASSISTANT_PRIMARY_MODEL,
      messages: [{ role: "user", content: "Say hi" }],
      max_tokens: 16,
      provider: {
        only: ["google-vertex"],
        zdr: true,
        data_collection: "deny",
        allow_fallbacks: true,
      },
    }),
  });
  let error = "";
  let provider = "";
  try {
    const data = (await response.json()) as {
      error?: { message?: unknown };
      provider?: unknown;
    };
    if (typeof data.error?.message === "string") error = clip(data.error.message);
    if (typeof data.provider === "string") provider = clip(data.provider);
  } catch {
    error = "unreadable body";
  }
  const pass = isExpectedRoutingRefusal(response.status, error);
  record(pass, {
    probe: "google-vertex",
    status: response.status,
    provider: provider || undefined,
    error: error || undefined,
  });
}

async function main(): Promise<number> {
  if (!key) {
    console.error("OPENROUTER_API_KEY is not set. Staging check was not sent.");
    return 2;
  }
  for (let i = 0; i < PROMPTS.length; i++) {
    const prompt = PROMPTS[i]!;
    try {
      const response = await fetch(OPENROUTER_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
          "x-title": "LEVEX",
        },
        body: JSON.stringify(assistantRequestBody([{ role: "user", content: prompt }], 32)),
      });
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        data = undefined;
      }
      // Body field only. x-openrouter-provider is not consulted.
      const bodyProvider = providerFromBody(data);
      const bodyModel = data && typeof data === "object" && typeof (data as { model?: unknown }).model === "string"
        ? (data as { model: string }).model
        : "";
      if (!response.ok || !bodyProvider) {
        const message = data && typeof data === "object" && typeof (data as { error?: { message?: unknown } }).error?.message === "string"
          ? (data as { error: { message: string } }).error.message
          : "";
        record(false, {
          n: i + 1,
          status: response.status,
          error: bodyProvider ? clip(message || `status ${response.status}`) : "provider missing from body",
          model: bodyModel ? publicRoutingLabel(bodyModel, key) : undefined,
        });
        continue;
      }
      const model = publicRoutingLabel(bodyModel, key);
      const provider = publicRoutingLabel(bodyProvider, key);
      const pass = isAllowedResponseModel(bodyModel) && isAllowedResponseProvider(bodyProvider);
      record(pass, { n: i + 1, model, provider });
    } catch (err) {
      const reason = err instanceof Error ? err.message : "error";
      record(false, { n: i + 1, error: clip(reason) });
    }
  }
  await probeGoogleVertex();
  const failed = results.some((pass) => !pass);
  const passed = results.filter(Boolean).length;
  emit({ summary: failed ? "FAIL" : "PASS", passed, failed: results.length - passed });
  console.log(failed ? "SUMMARY FAIL" : "SUMMARY PASS");
  return failed ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    const reason = err instanceof Error ? err.message : "failed";
    emit({ result: "FAIL", error: clip(reason) });
    console.log("SUMMARY FAIL");
    process.exit(1);
  });
