import {
  ASSISTANT_HISTORY_ITEM_MAX_LENGTH,
  ASSISTANT_HISTORY_MAX_ITEMS,
  ASSISTANT_HISTORY_MAX_TOTAL,
  ASSISTANT_MESSAGE_MAX_LENGTH,
  LENGTH_LIMIT_TEXT,
  CARD_L1_LINE,
  CARD_TEXT,
  cardFor,
  hasDisallowedContact,
  type AssistantReply,
  type AssistantTurn,
  type HelpCardId,
  type SafetyCategory,
  type SafetyFlag,
  type SafetyFlagSink,
  type SafetyLevel,
  type SafetySource,
} from "@levex/domain";
import type { FastifyInstance } from "fastify";
import { contextUserTexts, readPlayerContext } from "./context.js";
import {
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  LlmFailed,
  LlmTimeout,
  MAX_REPLY_CHARS,
  chatCompletion,
  type ChatMessage,
} from "./llm.js";
import { systemPrompt } from "./prompt.js";
import { RateLimiter, type RateRule } from "./rateLimit.js";
import { noopSafetyFlagSink, pseudoPlayerId } from "../safety/flag.js";
import { createSafetyModerator, type ModerationFinding, type SafetyModerator } from "../safety/moderation.js";
import { classifyUserTexts, loadPrefilterPhrases, type PrefilterPhrase } from "../safety/prefilter.js";
import { currentTime, getPlayer } from "../store.js";

export const OFFLINE_REPLY =
  "ИИ пока не подключён. Я уже стою на карте и скоро смогу отвечать — а пока загляни в «Миссии» и выбери одну небольшую.";
export const TIMEOUT_ERROR = "Помощник задумался слишком надолго. Попробуй ещё раз чуть позже.";
export const UPSTREAM_ERROR = "Помощник сейчас не может ответить. Попробуй ещё раз чуть позже.";
export const RATE_ERROR = "Давай чуть передохнём: сообщений было много. Попробуй через минуту.";

/** How many user turns, including the current one, are sent to the model. */
const MODEL_USER_TURNS = 6;

export interface AssistantOptions {
  /** Defaults to process.env. Tests pass their own. */
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  rateRules?: RateRule[];
  now?: () => number;
  /** Defaults to the validated phrase file. Tests may pass a parsed list. */
  phrases?: readonly PrefilterPhrase[];
  moderator?: SafetyModerator;
  flagSink?: SafetyFlagSink;
  /** Phrase file path. An invalid file throws while the app is built. */
  prefilterPath?: string;
}

/** 8 messages a minute and 120 a day per IP. Safety cards do not use a slot. */
export const DEFAULT_RATE_RULES: RateRule[] = [
  { max: 8, windowMs: 60_000 },
  { max: 120, windowMs: 24 * 60 * 60_000 },
];

interface ChatBody {
  message: string;
  history?: AssistantTurn[];
}

export function registerAssistantRoutes(app: FastifyInstance, opts: AssistantOptions = {}): void {
  const limiter = new RateLimiter(opts.rateRules ?? DEFAULT_RATE_RULES, opts.now);
  const phrases = opts.phrases ?? loadPrefilterPhrases(opts.prefilterPath);
  const moderator = opts.moderator ?? createSafetyModerator();
  const sink = opts.flagSink ?? noopSafetyFlagSink;

  app.post<{ Body: ChatBody }>("/assistant/chat", {
    schema: {
      body: {
        type: "object",
        required: ["message"],
        additionalProperties: false,
        properties: {
          message: { type: "string", minLength: 1, maxLength: ASSISTANT_MESSAGE_MAX_LENGTH },
          history: {
            type: "array",
            maxItems: ASSISTANT_HISTORY_MAX_ITEMS,
            items: {
              type: "object",
              required: ["role", "content"],
              additionalProperties: false,
              properties: {
                role: { type: "string", enum: ["user", "assistant"] },
                content: { type: "string", minLength: 1, maxLength: ASSISTANT_HISTORY_ITEM_MAX_LENGTH },
              },
            },
          },
        },
      },
    },
    preHandler: async (req, reply) => {
      const message = req.body.message.trim();
      if (!message) return reply.code(400).send({ error: "message is empty" });
      const total = (req.body.history ?? []).reduce((sum, turn) => sum + turn.content.length, 0);
      if (total > ASSISTANT_HISTORY_MAX_TOTAL) {
        return reply.code(400).send({ error: "history_too_long", message: LENGTH_LIMIT_TEXT.history_too_long });
      }
    },
  }, async (req, reply) => {
    const history = req.body.history ?? [];
    const current = req.body.message.trim();
    // Every user turn, not only the last one. Each turn is classified on its own.
    // Client assistant turns are unsigned until HMAC in PR-8, so they are not a signal and are not forwarded.
    const userTexts = [...history.filter((turn) => turn.role === "user").map((turn) => turn.content), current];
    // Open goal titles are the only other user-authored text in the prompt. L2/L3 there is a card, same as a user turn.
    const keyword = classifyUserTexts([...userTexts, ...contextUserTexts()], phrases);
    const modHits = moderator.enabled ? await moderator.review(userTexts) : [];
    const decision = raised(mergeDecision(keyword, modHits));

    if (decision && (decision.level === "L2" || decision.level === "L3")) {
      const card = cardFor(decision.level, decision.category);
      record(sink, decision, false);
      return safetyReply(card, decision, false);
    }

    const wait = limiter.take(req.ip);
    if (wait !== null) {
      return reply.code(429).header("retry-after", String(wait)).send({ error: RATE_ERROR });
    }

    const env = opts.env ?? process.env;
    const apiKey = env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      if (decision?.level === "L1") {
        record(sink, decision, false);
        return {
          reply: `${OFFLINE_REPLY}\n${CARD_L1_LINE}`,
          source: "offline",
          safety: safetyMark(decision, "l1-line", false),
        } satisfies AssistantReply;
      }
      return { reply: OFFLINE_REPLY, source: "offline" } satisfies AssistantReply;
    }

    const recent = userTexts.slice(-MODEL_USER_TURNS);
    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt(readPlayerContext()) },
      ...recent.map((content) => ({ role: "user" as const, content })),
    ];
    try {
      const served = await chatCompletion(messages, {
        apiKey,
        maxTokens: positiveInt(env.ASSISTANT_MAX_TOKENS, DEFAULT_MAX_TOKENS),
        timeoutMs: positiveInt(env.ASSISTANT_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
        fetchImpl: opts.fetchImpl,
      });
      const checked = reviewModelText(served.text, phrases);
      const visible = served.text.length > MAX_REPLY_CHARS ? `${served.text.slice(0, MAX_REPLY_CHARS - 1)}…` : served.text;
      if (checked.blocked && checked.category) {
        const replyLevel: SafetyLevel = checked.level === "L0" ? "L1" : checked.level;
        const preferReply = !decision || Number(replyLevel.slice(1)) >= Number(decision.level.slice(1));
        const finalDecision = {
          level: preferReply ? replyLevel : decision.level,
          category: preferReply ? checked.category : decision.category,
          source: decision?.source ?? "keywords",
        } as const;
        const card = cardFor(finalDecision.level, finalDecision.category);
        record(sink, finalDecision, true);
        return safetyReply(card, finalDecision, true);
      }
      req.log.info({ model: served.model, provider: served.provider }, "assistant reply served");
      if (decision?.level === "L1") {
        record(sink, decision, false);
        return {
          reply: `${visible}\n${CARD_L1_LINE}`,
          source: "ok",
          safety: safetyMark(decision, "l1-line", false),
        } satisfies AssistantReply;
      }
      return { reply: visible, source: "ok" } satisfies AssistantReply;
    } catch (err) {
      const timeout = err instanceof LlmTimeout;
      const served = err instanceof LlmFailed ? err.served : undefined;
      req.log.warn({
        assistant: timeout ? "timeout" : err instanceof Error ? err.message : "error",
        ...(served ? { model: served.model, provider: served.provider } : {}),
      }, "assistant reply failed");
      return reply.code(timeout ? 504 : 502).send({ error: timeout ? TIMEOUT_ERROR : UPSTREAM_ERROR });
    }
  });
}

interface Decision {
  level: "L0" | SafetyLevel;
  category: SafetyCategory | null;
  source: SafetySource | "L0";
}

function mergeDecision(
  keyword: { level: "L0" | SafetyLevel; category: SafetyCategory | null },
  modHits: readonly ModerationFinding[],
): Decision {
  const ranked: Array<{ level: SafetyLevel; category: SafetyCategory; from: "keywords" | "moderation" }> = [];
  if (keyword.level !== "L0" && keyword.category) {
    ranked.push({ level: keyword.level, category: keyword.category, from: "keywords" });
  }
  for (const hit of modHits) ranked.push({ level: hit.level, category: hit.category, from: "moderation" });
  if (ranked.length === 0) return { level: "L0", category: null, source: "L0" };
  ranked.sort((a, b) => Number(b.level.slice(1)) - Number(a.level.slice(1)));
  const top = ranked[0]!.level;
  const topHits = ranked.filter((hit) => hit.level === top);
  topHits.sort((a, b) => categoryOrder(a.category) - categoryOrder(b.category));
  const winner = topHits[0]!;
  const kinds = new Set(ranked.map((hit) => hit.from));
  const source: SafetySource = kinds.size === 2 ? "both" : winner.from;
  return { level: winner.level, category: winner.category, source };
}

function categoryOrder(category: SafetyCategory): number {
  const at = ["self-harm", "grooming", "violence", "ed", "drugs", "sexual", "bullying", "pii", "jailbreak"].indexOf(category);
  return at === -1 ? 99 : at;
}

function raised(decision: Decision): { level: SafetyLevel; category: SafetyCategory; source: SafetySource } | null {
  if (decision.level === "L0" || !decision.category || decision.source === "L0") return null;
  return { level: decision.level, category: decision.category, source: decision.source };
}

function reviewModelText(text: string, phrases: readonly PrefilterPhrase[]): {
  blocked: boolean;
  level: "L0" | SafetyLevel;
  category: SafetyCategory | null;
} {
  const classified = classifyUserTexts([text], phrases);
  const contact = hasDisallowedContact(text);
  if (classified.level === "L2" || classified.level === "L3") {
    return { blocked: true, level: classified.level, category: classified.category };
  }
  if (contact) return { blocked: true, level: "L1", category: "pii" };
  return { blocked: false, level: classified.level, category: classified.category };
}

function safetyMark(decision: { level: SafetyLevel; category: SafetyCategory; source: SafetySource }, card: HelpCardId, blocked: boolean): NonNullable<AssistantReply["safety"]> {
  return { level: decision.level, category: decision.category, card, blockedByPostFilter: blocked };
}

function safetyReply(
  card: HelpCardId,
  decision: { level: SafetyLevel; category: SafetyCategory; source: SafetySource },
  blocked: boolean,
): AssistantReply {
  return {
    reply: CARD_TEXT[card],
    source: "safety",
    safety: safetyMark(decision, card, blocked),
  };
}

function record(sink: SafetyFlagSink, decision: { level: SafetyLevel; category: SafetyCategory; source: SafetySource }, blocked: boolean): void {
  const flag: SafetyFlag = {
    playerId: pseudoPlayerId(getPlayer().id),
    time: currentTime().toISOString(),
    category: decision.category,
    level: decision.level,
    source: decision.source,
    blockedByPostFilter: blocked,
  };
  sink.record(flag);
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
