// Keeps the phone app (/add) on the phone so it opens with no connection. Its scope is /add, so the dashboard's own
// pages never pass through here, and it never touches /api: what waits to be sent lives in the page (src/phone).
const CACHE = "phone-app";
const PAGE = "/add";

/** Fetch the page and every file it names, and only then swap the page in, so what is kept always works as a set. */
async function refresh() {
  const response = await fetch(PAGE, { cache: "no-cache" });
  const html = await response.clone().text();
  // a sign-in page from a hotel network answers 200 too: only our own page may replace the kept one
  if (!response.ok || !html.includes('id="add-root"')) throw new Error("not the phone app");
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);
  const cache = await caches.open(CACHE);
  for (const file of files) {
    if (file.startsWith("/assets/") && (await cache.match(file))) continue; // the name carries a hash of the content
    const copy = await fetch(file);
    if (!copy.ok) throw new Error(`missing ${file}`);
    await cache.put(file, copy);
  }
  await cache.put(PAGE, response);
  for (const kept of await cache.keys()) {
    const path = new URL(kept.url).pathname;
    if (path !== PAGE && !files.includes(path)) await cache.delete(kept);
  }
}

self.addEventListener("install", (event) => event.waitUntil(refresh().then(() => self.skipWaiting())));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  const page = event.request.mode === "navigate";
  // the kept copy answers at once; a newer version is fetched behind it and shows the next time the app opens
  event.respondWith(caches.match(page ? PAGE : event.request, { cacheName: CACHE }).then((kept) => kept ?? fetch(event.request)));
  if (page) event.waitUntil(refresh().catch(() => {}));
});
