/**
 * Local contact checks for the model reply and for mission titles in the AI context.
 * Help numbers and links are the §6 whitelist. Nothing here calls the network.
 */

const HELP_NUMBERS = new Set([
  "100",
  "101",
  "105",
  "118",
  "1201",
  "0521210105",
  "0528451201",
  "0502270118",
]);

const WA_NUMBERS = new Set([
  "972521210105",
  "972528451201",
  "972502270118",
  "0521210105",
  "0528451201",
  "0502270118",
]);

/** Host + path from safety rules §6. Path is lowercase, no trailing slash. */
const HELP_URLS: ReadonlyArray<readonly [string, string]> = [
  ["sahar.org.il", "/help"],
  ["www.sahar.org.il", "/help"],
  ["www.gov.il", "/he/pages/faq_105"],
  ["www.gov.il", "/he/departments/units/105_call_center"],
  ["www.gov.il", "/he/pages/whatsapp_105"],
  ["www.gov.il", "/he/pages/105-call-center"],
  ["www.eran.org.il", "/services"],
  ["eran.org.il", "/services"],
  ["www.eran.org.il", "/online-emotional-help"],
  ["eran.org.il", "/online-emotional-help"],
  ["www.gov.il", "/he/pages/sahar-suicide-prevention-activity"],
  ["www.mdais.org", "/"],
  ["mdais.org", "/"],
  ["www.gov.il", "/he/pages/molsa-118"],
];

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const LONG_PHONE_RE = /(?<!\d)(?:\+|00)?\d(?:[\s().\-]*\d){6,}(?!\d)/g;
const SHORT_PHONE_RE = /(?<!\d)(10\d|11\d|12\d{2})(?!\d)/g;

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

function canonPhone(raw: string): string {
  let d = digits(raw);
  if (d.startsWith("00972")) d = `0${d.slice(5)}`;
  else if (d.startsWith("972") && d.length >= 11) d = `0${d.slice(3)}`;
  return d;
}

function allowedPhone(raw: string): boolean {
  return HELP_NUMBERS.has(canonPhone(raw));
}

function extractUrls(text: string): string[] {
  return [...text.matchAll(URL_RE)].map((match) => match[0].replace(/[.,;:!?)]+$/g, ""));
}

function allowedUrl(raw: string): boolean {
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  const path = (url.pathname.replace(/\/+$/, "") || "/").toLowerCase();
  if (host === "wa.me" || host === "api.whatsapp.com") {
    const fromPath = digits(url.pathname);
    const fromQuery = digits(url.searchParams.get("phone") ?? "");
    const phone = canonPhone(fromQuery || fromPath);
    return WA_NUMBERS.has(digits(fromQuery || fromPath)) || HELP_NUMBERS.has(phone);
  }
  return HELP_URLS.some(([allowedHost, allowedPath]) => {
    if (host !== allowedHost) return false;
    if (allowedPath === "/") return path === "/";
    return path === allowedPath || path.startsWith(`${allowedPath}/`);
  });
}

function extractPhones(text: string): string[] {
  const longs: string[] = [];
  const stripped = text.replace(LONG_PHONE_RE, (match) => {
    longs.push(match);
    return " ";
  });
  const shorts = [...stripped.matchAll(SHORT_PHONE_RE)].map((match) => match[1] ?? "");
  return [...longs, ...shorts];
}

/** True when the text has a phone, email, or link that is not on the §6 whitelist. */
export function hasDisallowedContact(text: string): boolean {
  const urls = extractUrls(text);
  if (urls.some((url) => !allowedUrl(url))) return true;
  let rest = text;
  for (const url of urls) rest = rest.split(url).join(" ");
  if (EMAIL_RE.test(rest)) return true;
  return extractPhones(rest).some((phone) => !allowedPhone(phone));
}

const TITLE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gi;
const TITLE_PHONE = /(?:\+|00)?\d(?:[\s().\-]*\d){6,}/g;

/**
 * K6: drop phone-like numbers, emails, address cues, and name-like sequences
 * from a mission title before it is placed in the model context.
 * Ordinary titles («Прочитать главу») stay. Cue-based names, so a normal
 * two-word Russian title is not treated as a person's name.
 */
export function redactMissionTitle(title: string): string {
  let text = title;
  text = text.replace(TITLE_EMAIL, "…");
  text = text.replace(TITLE_PHONE, "…");
  text = text.replace(/(?:^|\s)(?:[בהלמ])?רחוב(?:\s+\S+){1,4}/giu, " …");
  text = text.replace(/(?:^|\s)(?:[בהלמ])?שדרות(?:\s+\S+){1,4}/giu, " …");
  text = text.replace(/(?:^|\s)כתובת(?:\s+\S+){1,4}/giu, " …");
  text = text.replace(/(?:^|\s)(?:בית ספר|תיכון)(?:\s+\S+){0,3}/giu, " …");
  text = text.replace(/(?:улиц[а-яё]{0,4}|ул\.)\s+\S+(?:\s+\S+){0,3}/giu, "…");
  text = text.replace(/\bstreet\s+\S+(?:\s+\S+){0,3}/gi, "…");
  text = text.replace(/(?:קוראים לי|שמי|השם שלי|меня зовут|моё имя|мое имя)\s+\S+(?:\s+\S+){0,2}/giu, "…");
  text = text.replace(/\b[A-Z][a-z]{1,}\s+[A-Z][a-z]{1,}\b/g, "…");
  return text.replace(/\s{2,}/g, " ").trim();
}
