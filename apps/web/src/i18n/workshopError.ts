import type { Locale } from "@levex/domain";
import { ApiError, errorMessage } from "../api";
import { fill } from "./format";
import type { Catalog } from "./ru";

const FIELD_IDS = ["title", "idea", "result", "step", "steps", "note", "nickname", "message", "image", "id", "history", "ready"] as const;
const KIND_IDS = ["empty", "short", "long", "type", "required", "invalid"] as const;

type FieldId = (typeof FIELD_IDS)[number];
type KindId = (typeof KIND_IDS)[number];

export const FIELD_ERROR_FIELDS = FIELD_IDS;
export const FIELD_ERROR_KINDS = KIND_IDS;

const FIELD_OF: Array<[string, FieldId]> = [
  ["record_title", "title"],
  ["ready", "ready"],
  ["history", "history"],
  ["nickname", "nickname"],
  ["message", "message"],
  ["image", "image"],
  ["result", "result"],
  ["steps", "steps"],
  ["step", "step"],
  ["title", "title"],
  ["idea", "idea"],
  ["note", "note"],
  ["id", "id"],
  ["field", "title"],
];

function fieldKind(code: string): { field: FieldId; kind: KindId } | null {
  const kind: KindId | null = code.endsWith("_too_long") ? "long"
    : code.endsWith("_too_short") || code.endsWith("_too_few") ? "short"
    : code.endsWith("_wrong_type") ? "type"
    : code.endsWith("_empty") ? "empty"
    : code.endsWith("_required") ? "required"
    : code.endsWith("_invalid") ? "invalid"
    : null;
  if (!kind) return null;
  const field = FIELD_OF.find(([prefix]) => code === prefix || code.startsWith(`${prefix}_`))?.[1];
  return field ? { field, kind } : null;
}

export function fieldErrorLine(catalog: Catalog, field: FieldId, kind: KindId, locale: Locale): string {
  const w = catalog.workshop;
  return fill(w.fieldLine, { field: w.fields[field], kind: w.kinds[kind] }, locale);
}

export function workshopErrorLine(catalog: Catalog, code: string, locale: Locale): string | null {
  const known = catalog.workshop.errors[code as keyof Catalog["workshop"]["errors"]];
  if (known) return known;
  const pair = fieldKind(code);
  return pair ? fieldErrorLine(catalog, pair.field, pair.kind, locale) : null;
}

export function benchError(err: unknown, catalog: Catalog, locale: Locale): string {
  if (err instanceof ApiError && err.code) {
    const line = workshopErrorLine(catalog, err.code, locale);
    if (line) return line;
  }
  return errorMessage(err);
}
