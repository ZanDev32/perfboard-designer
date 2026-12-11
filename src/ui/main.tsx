import {StrictMode} from "react";
import {createRoot} from "react-dom/client";
import "../style.css";
import {App} from "./App";

// A tab left open across a deploy holds the old bundle, and a chunk it half-loaded says nothing about
// the build under it. Reload once into the new one instead of running a mix (a feature then looks
// missing, or a view fails to open). Session-stamped, so a broken network can't reload in a loop.
const RELOAD_KEY = "chunk_reloaded_at";
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
  if (Date.now() - last < 60_000) return;
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  window.location.reload();
});

// The editor's entrypoint (app/index.html loads it): the whole page is the React app.
const root = document.getElementById("root");
if (!root) throw new Error("app/index.html has no #root to show the editor in.");
createRoot(root).render(
  <StrictMode>
    <App/>
  </StrictMode>,
);
