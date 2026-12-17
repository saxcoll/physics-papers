// Bump VERSION when the caching strategy or the shell file list changes.
const VERSION = "v3";
const SHELL_CACHE = `physicspapers-shell-${VERSION}`;
const CONTENT_CACHE = `physicspapers-content-${VERSION}`;
const KNOWN_CACHES = [SHELL_CACHE, CONTENT_CACHE];

const SHELL_FILES = [
  "./",
  "./index.html",
  "./assets/app.js",
  "./assets/styles.css",
  "./assets/favicon.svg",
  "./assets/vendor/katex/katex.min.css",
  "./assets/vendor/katex/katex.min.js",
  "./assets/vendor/katex/auto-render.min.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith("physicspapers-") && !KNOWN_CACHES.includes(key)).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isCacheable(response) {
  return response && (response.ok || response.type === "opaque");
}

// Shell + paper index + paper JSON: network first so new content shows up; fall back to cache offline.
async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (isCacheable(response)) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = (await cache.match(request, { ignoreSearch: true })) || (fallbackUrl ? await cache.match(fallbackUrl) : undefined);
    if (cached) return cached;
    throw err;
  }
}

// Figures and KaTeX fonts: serve the saved copy at once, refresh in the background.
async function staleWhileRevalidate(event, cacheName) {
  const { request } = event;
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const refresh = fetch(request)
    .then((response) => {
      if (isCacheable(response)) cache.put(request, response.clone());
      return response;
    })
    .catch(() => undefined);
  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }
  const response = await refresh;
  return response || Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const scopePath = new URL(self.registration.scope).pathname;
  const path = url.pathname.startsWith(scopePath) ? url.pathname.slice(scopePath.length) : url.pathname;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, SHELL_CACHE, "./index.html"));
  } else if (path === "content/papers.json" || path === "content/notation.json" || path.startsWith("content/papers/")) {
    event.respondWith(networkFirst(request, CONTENT_CACHE));
  } else if (path.startsWith("content/figures/") || path.startsWith("assets/vendor/katex/fonts/")) {
    event.respondWith(staleWhileRevalidate(event, CONTENT_CACHE));
  } else {
    event.respondWith(networkFirst(request, SHELL_CACHE));
  }
});
