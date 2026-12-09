/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // "short" is a screen under 840px tall (a 768p laptop): the glance view drops its secondary rows so nothing clips.
      screens: { short: { raw: "(max-height: 840px)" } },
      colors: {
        // a charcoal studio backdrop: neutral greys with a faint cool cast, a silver accent, and green kept for "healthy" only
        accent: "#dfe3e8",
        ok: "#5fcf8a",
        ink: { 950: "#0a0a0c", 900: "#121214", 800: "#1a1b1e", 700: "#26282c", 600: "#35383d", 500: "#55585f", 400: "#75797f", 300: "#9da1a8", 200: "#cfd2d7" },
      },
      fontFamily: { sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"], mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"] },
    },
  },
  plugins: [],
};
