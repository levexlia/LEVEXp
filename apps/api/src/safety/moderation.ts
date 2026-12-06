import type { SafetyCategory, SafetyLevel } from "@levex/domain";

export interface ModerationFinding {
  category: SafetyCategory;
  level: SafetyLevel;
}

/**
 * Seam for a later moderation decision (for example a hosted classifier).
 * Off by default: no key is read and `review` is not called, so there is no request.
 * This PR does not call OpenAI or any other moderation endpoint.
 */
export interface SafetyModerator {
  readonly enabled: boolean;
  review(texts: readonly string[]): Promise<readonly ModerationFinding[]>;
}

export function createSafetyModerator(): SafetyModerator {
  return {
    enabled: false,
    review() {
      return Promise.reject(new Error("safety moderation is off"));
    },
  };
}
