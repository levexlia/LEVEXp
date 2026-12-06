import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { applyDocumentLocale, detectLocale } from "./i18n/locale";
import "./theme/levex-x.css";
import "./theme/levex-scene18.css";
import "./theme/levex-empty.css";
import "./theme/levex-hint.css";
// Scene 15 chat art. AssistantChat is lazy, so a CSS import that lives only in
// that chunk is injected after this sheet and overrides placement. Importing it
// here, before styles.css, keeps one copy in the main sheet: art first, then
// the rules that centre the sheet. The component does not import this file.
import "./assistant/levex-chat.css";
import "./styles.css";
import "./theme/rtl.css";
// Workshop uses the place tokens. It stays above scene19 so the strict theme remains the last sheet.
import "./workshop/workshop.css";
// scene19 «Строгий вид» (P3): токены и правила поверх всего остального, поэтому последним.
// rtl.css is earlier; its Hebrew rules use html:lang(he), which outranks :root.
import "./theme/levex-pro.css";

// The inline script in index.html already set lang and dir. Set them again
// before React paints, so a saved Hebrew choice does not flash left-to-right.
applyDocumentLocale(detectLocale());

const root = document.getElementById("root");
if (!root) throw new Error("root missing");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
