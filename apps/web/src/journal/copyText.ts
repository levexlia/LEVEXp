/**
 * P8: copy plain text only on the player's tap. Clipboard API first; where it is missing or refused
 * (http, older browsers, permissions) the visible text field is selected and `document.execCommand("copy")`
 * is tried. `false` — nothing copied; the text is left selected so it can be copied by hand.
 */
export async function copyText(text: string, field: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the selection fallback
  }
  if (!field) return false;
  field.focus();
  field.select();
  field.setSelectionRange?.(0, text.length);
  try {
    return typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    return false;
  }
}

export const COPY_DONE = "Итог недели скопирован";
export const COPY_FAILED = "Скопировать не получилось. Текст выделен — его можно скопировать вручную.";
