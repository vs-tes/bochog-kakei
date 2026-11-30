const CACHE = "bochog-kakei-v22";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=22",
  "./app.js?v=22",
  "./db.js",
  "./debits.js",
  "./export.js",
  "./sync-client.js",
  "./cloud-sync.js",
  "./manifest.webmanifest",
  "./apple-touch-icon.png",
  "./icons/icon.svg",
  "./icons/icon-32.png",
  "./icons/icon-120.png",
  "./icons/icon-152.png",
  "./icons/icon-167.png",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

async function fromNetwork(request, fallback) {
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
    }
    return response;
  } catch (err) {
    const cached = await caches.match(request);
    if (cached) return cached;
    if (fallback) {
      const shell = await caches.match(fallback);
      if (shell) return shell;
    }
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes("/api/")) return;

  const documentRequest = event.request.mode === "navigate" || event.request.destination === "document";
  event.respondWith(fromNetwork(event.request, documentRequest ? "./index.html" : null));
});
