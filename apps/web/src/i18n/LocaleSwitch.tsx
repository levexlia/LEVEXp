import { useI18n } from "./useI18n";

/** Header (and the server-down screen) language control. Persists in localStorage. */
export function LocaleSwitch() {
  const { locale, setLocale, t } = useI18n();
  return (
    <label className="locale-switch">
      <span className="sr-only">{t.locale.label}</span>
      <select aria-label={t.locale.label} value={locale} onChange={(event) => setLocale(event.target.value === "he" ? "he" : "ru")}>
        <option value="he">{t.locale.he}</option>
        <option value="ru">{t.locale.ru}</option>
      </select>
    </label>
  );
}
