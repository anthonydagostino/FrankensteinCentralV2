// ESLint flat config. Warnings are promoted to errors in CI with --max-warnings 0.
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "coverage", "node_modules"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  reactHooks.configs.flat["recommended-latest"],
  reactRefresh.configs.vite,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
  },
  { files: ["public/*-sw.js"], languageOptions: { globals: globals.serviceworker } },
  {
    files: ["src/__tests__/**"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    // Browser integration scripts run under node and drive a page, so both sets of globals apply.
    files: ["e2e/**/*.mjs"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
);
