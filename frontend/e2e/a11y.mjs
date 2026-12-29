// Automated accessibility check for the new interface: axe-core on every page at phone and desktop widths, in both
// themes, against a mock-mode backend. Fails on any serious or critical violation. Run by scripts/e2e.sh.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { AxeBuilder } = require("@axe-core/playwright");

const base = process.env.BASE_URL || "http://127.0.0.1:8777";
const password = process.env.PASSWORD || "anything";
const pages = [
  "/",
  "/money",
  "/health",
  "/life",
  "/systems",
  "/more",
  "/tasks",
  "/city",
  "/week",
  "/character",
  "/character?tab=climb",
  "/character?tab=gear",
  "/character?tab=progress",
  "/character?tab=story",
  "/character?tab=year",
  "/add",
  "/smart-home",
  "/preview",
  "/wall",
];
const sizes = [
  [390, 844],
  [1440, 900],
];
let failures = 0;
const browser = await chromium.launch();
// Sign in once and carry the cookie into every context: the login endpoint limits attempts per address.
const login = await browser.newContext();
const reply = await login.request.post(`${base}/api/auth/login`, { data: { password } });
if (!reply.ok()) {
  console.log(`accessibility: login failed with ${reply.status()}`);
  process.exit(1);
}
const storageState = await login.storageState();
await login.close();
for (const theme of ["dark", "light"]) {
  for (const [width, height] of sizes) {
    const ctx = await browser.newContext({ viewport: { width, height }, storageState });
    await ctx.addInitScript(
      ([t]) => {
        localStorage.setItem("fc.ui", "new");
        localStorage.setItem("fc.theme", t);
      },
      [theme],
    );
    const page = await ctx.newPage();
    for (const path of pages) {
      await page.goto(base + path, { waitUntil: "networkidle" });
      await page.waitForTimeout(500);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).exclude(".classic-island").analyze();
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      for (const v of bad) {
        failures += 1;
        console.log(`${theme} ${width}px ${path}: ${v.id} (${v.impact}) ${v.help}`);
        for (const n of v.nodes.slice(0, 3)) console.log(`    ${n.target.join(" ")}`);
      }
    }
    await ctx.close();
  }
}
await browser.close();
if (failures) {
  console.log(`accessibility: ${failures} serious or critical violations`);
  process.exit(1);
}
console.log("accessibility: no serious or critical violations");
