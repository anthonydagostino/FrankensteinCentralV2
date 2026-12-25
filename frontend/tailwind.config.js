/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./add.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // "short" is a screen under 840px tall (a 768p laptop): the glance view drops its secondary rows so nothing clips.
      screens: { short: { raw: "(max-height: 840px)" } },
      colors: {
        // the new interface reads design tokens (src/ui/tokens.css); components use these names, never a raw value
        bg: "rgb(var(--c-bg) / <alpha-value>)",
        surface: "rgb(var(--c-surface) / <alpha-value>)",
        raised: "rgb(var(--c-raised) / <alpha-value>)",
        txt: "rgb(var(--c-text) / <alpha-value>)",
        txt2: "rgb(var(--c-text2) / <alpha-value>)",
        control: "rgb(var(--c-control) / <alpha-value>)",
        onfill: "rgb(var(--c-on-fill) / <alpha-value>)",
        schedule: "rgb(var(--c-schedule) / <alpha-value>)",
        money: "rgb(var(--c-money) / <alpha-value>)",
        health: "rgb(var(--c-health) / <alpha-value>)",
        travel: "rgb(var(--c-travel) / <alpha-value>)",
        systems: "rgb(var(--c-systems) / <alpha-value>)",
        warning: "rgb(var(--c-warning) / <alpha-value>)",
        urgent: "rgb(var(--c-urgent) / <alpha-value>)",
        // a charcoal studio backdrop: neutral greys with a faint cool cast, a silver accent, and green kept for "healthy" only
        accent: "#dfe3e8",
        ok: "#5fcf8a",
        ink: { 950: "#0a0a0c", 900: "#121214", 800: "#1a1b1e", 700: "#26282c", 600: "#35383d", 500: "#55585f", 400: "#75797f", 300: "#9da1a8", 200: "#cfd2d7" },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
        legible: ['"Atkinson Hyperlegible Next Variable"', "system-ui", "-apple-system", '"Segoe UI"', "sans-serif"],
      },
      // the new interface's type scale in pixels: nothing below 13, body 16
      fontSize: {
        small: ["13px", { lineHeight: "18px" }],
        body: ["16px", { lineHeight: "24px" }],
        title: ["20px", { lineHeight: "26px", fontWeight: "600" }],
        answer: ["28px", { lineHeight: "32px", fontWeight: "700" }],
        hero: ["40px", { lineHeight: "44px", fontWeight: "700" }],
        "hero-phone": ["30px", { lineHeight: "34px", fontWeight: "700" }],
      },
      borderRadius: { control: "8px", tile: "16px", band: "24px" },
      boxShadow: { float: "0 12px 32px rgb(0 0 0 / 0.35)" },
    },
  },
  plugins: [],
};
