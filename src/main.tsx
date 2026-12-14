import { render } from "preact";
import App from "./App";
import "./styles.css";

// UI direction preview (branch hark/ui-directions-v2): ?ui=d1…d5 picks one
// of the five v2 looks and remembers it; ?ui=off goes back to the shipped
// look. Only the look changes — data, maths and sync are untouched.
try {
  const q = new URLSearchParams(location.search).get("ui");
  if (q === "off") localStorage.removeItem("carapp.ui");
  else if (q && /^d[1-5]$/.test(q)) localStorage.setItem("carapp.ui", q);
  const ui = localStorage.getItem("carapp.ui");
  if (ui) document.documentElement.dataset.ui = ui;
} catch { /* private mode: shipped look */ }

render(<App />, document.getElementById("root")!);
