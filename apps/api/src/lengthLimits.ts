import { LENGTH_LIMIT_TEXT, type LengthLimitCode } from "@levex/domain";

interface ValidationIssue {
  instancePath?: string;
  keyword?: string;
  params?: { limit?: number };
}

/**
 * Ajv length failures the player can meet: chat and the workbench.
 * Other validation errors stay on Fastify's own reply.
 */
export function lengthLimitFromValidation(error: unknown): { error: LengthLimitCode; message: string } | null {
  if (!error || typeof error !== "object") return null;
  const record = error as { validation?: ValidationIssue[]; validationContext?: string };
  for (const issue of record.validation ?? []) {
    const code = matchIssue(issue, record.validationContext);
    if (code) return { error: code, message: LENGTH_LIMIT_TEXT[code] };
  }
  return null;
}

function matchIssue(issue: ValidationIssue, context: string | undefined): LengthLimitCode | null {
  const path = issue.instancePath ?? "";
  const limit = issue.params?.limit;
  if (issue.keyword === "maxLength") {
    if (path === "/message" && limit === 500) return "message_too_long";
    if (/^\/history\/\d+\/content$/.test(path) && limit === 2000) return "history_item_too_long";
    if (path === "/title" && limit === 60) return "title_too_long";
    if (path === "/idea" && limit === 200) return "idea_too_long";
    if (path === "/resultNote" && limit === 140) return "result_too_long";
    if ((path === "/title" || /\/title$/.test(path) || /^\/readyWhen\/\d+$/.test(path)) && limit === 80) return "step_too_long";
    if ((context === "params" && (path === "/id" || path === "/stepId")) || path === "/id" || path === "/stepId") {
      if (limit === 80) return "id_too_long";
    }
  }
  if (issue.keyword === "maxItems" && path === "/steps" && limit === 12) return "too_many_steps";
  return null;
}
