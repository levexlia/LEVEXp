import { lengthLimitText } from "@levex/domain";

interface ValidationIssue {
  instancePath?: string;
  keyword?: string;
  params?: { limit?: number; missingProperty?: string };
}

/**
 * Ajv failures the player can meet. The reply is a stable code and a calm line.
 * The entered text, the pattern, and the URL are not copied into the reply.
 * Anything still unmapped becomes `field_invalid`, so the English Ajv line stays on the server.
 */
export function lengthLimitFromValidation(error: unknown): { error: string; message: string } | null {
  if (!error || typeof error !== "object") return null;
  const issues = (error as { validation?: ValidationIssue[] }).validation;
  if (!issues?.length) return null;
  for (const issue of issues) {
    const code = matchIssue(issue);
    const message = code ? lengthLimitText(code) : null;
    if (code && message) return { error: code, message };
  }
  const message = lengthLimitText("field_invalid");
  return message ? { error: "field_invalid", message } : null;
}

function matchIssue(issue: ValidationIssue): string | null {
  const path = issue.instancePath ?? "";
  const limit = issue.params?.limit;
  const slug = fieldSlug(path, issue.params?.missingProperty);
  switch (issue.keyword) {
    case "maxLength":
      return maxLengthCode(path, limit);
    case "minLength":
      return limit !== undefined && limit > 1 ? `${slug}_too_short` : `${slug}_empty`;
    case "maxItems":
      return path === "/steps" && limit === 12 ? "too_many_steps" : `${slug}_invalid`;
    case "minItems":
      return limit !== undefined && limit > 1 ? `${slug}_too_few` : `${slug}_empty`;
    case "required":
      return `${slug}_required`;
    case "type":
      return `${slug}_wrong_type`;
    case "pattern":
    case "enum":
    case "const":
    case "format":
      return `${slug}_invalid`;
    default:
      return null;
  }
}

function maxLengthCode(path: string, limit: number | undefined): string | null {
  if (path === "/message" && limit === 500) return "message_too_long";
  if (/^\/history\/\d+\/content$/.test(path) && limit === 2000) return "history_item_too_long";
  if (path === "/title" && limit === 60) return "title_too_long";
  if (path === "/idea" && limit === 200) return "idea_too_long";
  if (path === "/resultNote" && limit === 140) return "result_too_long";
  if ((path === "/title" || /\/title$/.test(path) || /^\/readyWhen\/\d+$/.test(path)) && limit === 80) return "step_too_long";
  if ((path === "/id" || path === "/stepId") && limit === 80) return "id_too_long";
  return null;
}

function fieldSlug(path: string, missing?: string): string {
  const leaf = missing ?? path.split("/").filter(Boolean).at(-1) ?? "";
  if (path.includes("/steps/") || path.startsWith("/readyWhen/")) {
    if (leaf === "title" || path.startsWith("/readyWhen/")) return "step";
  }
  switch (leaf) {
    case "resultNote":
      return "result";
    case "title":
      return "title";
    case "message":
      return "message";
    case "content":
      return "history_item";
    case "steps":
      return "steps";
    case "id":
    case "stepId":
    case "frameId":
    case "candidateId":
      return "id";
    case "nickname":
      return "nickname";
    case "idea":
      return "idea";
    case "note":
      return "note";
    case "imageUrl":
      return "image";
    default:
      return "field";
  }
}
