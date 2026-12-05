/**
 * Staging check for assistant routing.
 *
 * Reads OPENROUTER_API_KEY from the environment. Sends five short requests
 * through chatCompletion (the same body the API sends) and one probe that
 * asks OpenRouter for google-vertex only. Prints model and provider, or a
 * status and at most 50 characters of an error. Never prints the key.
 *
 *   OPENROUTER_API_KEY=… npx tsx apps/api/scripts/check-assistant-routing.ts
 *
 * Exit 0: five replies, and the google-vertex probe was rejected.
 * Exit 1: a live request failed, or the probe was served.
 * Exit 2: no key was set, so nothing was sent.
 */
import { chatCompletion, OPENROUTER_URL } from "../src/assistant/llm.js";
import { ASSISTANT_PRIMARY_MODEL } from "../src/assistant/modelConfig.js";

const PROMPTS = [
  "Say hi in Hebrew in 5 words",
  "Reply with the single word hello.",
  "Name one color in one word.",
  "Reply with the word ok.",
  "Count from one to three.",
];

const key = process.env.OPENROUTER_API_KEY?.trim() ?? "";

function clip(text: string): string {
  const hidden = key ? text.split(key).join("[redacted]") : text;
  return hidden.slice(0, 50);
}

function emit(record: Record<string, unknown>): void {
  const line = JSON.stringify(record);
  if (key && line.includes(key)) {
    console.log(JSON.stringify({ error: "suppressed output that contained the key" }));
    return;
  }
  console.log(line);
}

async function probeGoogleVertex(): Promise<boolean> {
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
  const rejected = !response.ok && !/google/i.test(provider);
  emit({
    probe: "google-vertex",
    status: response.status,
    rejected,
    provider: provider || undefined,
    error: error || undefined,
  });
  return rejected;
}

async function main(): Promise<number> {
  if (!key) {
    console.error("OPENROUTER_API_KEY is not set. Staging check was not sent.");
    return 2;
  }
  let failed = false;
  for (let i = 0; i < PROMPTS.length; i++) {
    const prompt = PROMPTS[i]!;
    try {
      const served = await chatCompletion([{ role: "user", content: prompt }], {
        apiKey: key,
        maxTokens: 32,
        timeoutMs: 30_000,
      });
      emit({ n: i + 1, model: served.model, provider: served.provider });
      const allowed = served.provider === "Azure" || served.provider === "Amazon Bedrock"
        || served.provider === "azure" || served.provider === "amazon-bedrock";
      if (!allowed) failed = true;
    } catch (err) {
      failed = true;
      const reason = err instanceof Error ? err.message : "error";
      emit({ n: i + 1, error: clip(reason) });
    }
  }
  const rejected = await probeGoogleVertex();
  if (!rejected) failed = true;
  return failed ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    const reason = err instanceof Error ? err.message : "failed";
    emit({ error: clip(reason) });
    process.exit(1);
  });
