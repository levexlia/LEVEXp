import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme/levex-x.css";
import "./theme/levex-scene18.css";
import "./theme/levex-empty.css";
import "./theme/levex-hint.css";
import "./styles.css";
// scene19 «Строгий вид» (P3): токены и правила поверх всего остального, поэтому последним.
import "./theme/levex-pro.css";

const root = document.getElementById("root");
if (!root) throw new Error("root missing");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
