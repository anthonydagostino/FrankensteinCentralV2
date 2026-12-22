import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "./ui/tokens.css";
import "./index.css";
import { reloadOnce } from "./lib/reload";

// After a deploy, a tab still on the old build asks for page files that are gone. Reload to pick up the new build.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadOnce()) event.preventDefault();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
