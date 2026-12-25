/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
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
