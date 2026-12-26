/// <reference types="vitest" />
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// the product version (VERSION at the repository root, /VERSION in the Docker build stage) baked into the bundle, so a
// page can tell it is running an old build; with no file the bundle carries no version and never reloads for one
function readVersion(): string {
  for (const file of [new URL("../VERSION", import.meta.url), "/VERSION"]) {
    try {
      return readFileSync(file, "utf8").trim();
    } catch {
      /* not here */
    }
  }
  return "";
}
const version = readVersion();

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:8000", changeOrigin: true },
    },
  },
  // two pages: the dashboard, and the small phone app at /add that has to open without a connection
  build: { outDir: "dist", sourcemap: false, rolldownOptions: { input: { main: "index.html", add: "add.html" } } },
  test: { environment: "jsdom", globals: true, setupFiles: ["./src/__tests__/setup.ts"], pool: "vmThreads" },
});
