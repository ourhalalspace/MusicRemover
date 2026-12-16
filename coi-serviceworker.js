/*
 * COOP/COEP + cache offline service worker for Music Remover — Standalone Local Vocal Studio.
 * GitHub Pages cannot configure these response headers directly.
 *
 */
var CACHE_PREFIX = "mr-app-";
var CACHE_VERSION = "0";
try { CACHE_VERSION = new URL(self.location.href).searchParams.get("v") || "0"; } catch (error) {}
var CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

/* Berkas kecil yang disimpan saat install. Yang gagal diambil dilewati (tidak membatalkan install).
   ort/*.wasm sengaja tidak di sini: disimpan otomatis saat pertama dipakai (11 MB dan 22 MB). */
var PRECACHE_STATIC = [
  "./", "index.html", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
  "fonts/outfit-latin-wght-normal.woff2", "fonts/fraunces-latin-wght-normal.woff2",
  "fonts/jetbrains-mono-latin-wght-normal.woff2",
  "lib/lame.min.js",
  "ort/ort.wasm.min.js", "ort/ort.webgpu.min.js", "ort/ort-wasm-simd-threaded.mjs", "ort/ort-wasm-simd-threaded.jsep.mjs"
];
var PRECACHE_SCRIPTS = [
  "theme.js", "vp-diag.js", "media-coordinator.js", "studio-ui.js", "styles/fonts.css", "styles/studio.css", "styles/liquid-glass.css",
  "models-config.js", "exporter.js", "mp4mux.js", "zip.js", "vp9webm.js", "mobile.js", "convenience.js",
  "worker.js", "dsp.js", "dsp-worker.js", "spleeter-stages.js", "pipeline.js", "dsp-pool.js", "firstproc.js", "encoder.js",
];

function wrap(response) {
  if (response.status === 0 || response.type === "opaque" || response.type === "opaqueredirect" || response.status === 206) {
    return response;
  }
  var headers = new Headers(response.headers);
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: headers
  });
}

async function precache() {
  var cache = await caches.open(CACHE_NAME);
  var q = CACHE_VERSION && CACHE_VERSION !== "0" ? "?v=" + encodeURIComponent(CACHE_VERSION) : "";
  var list = PRECACHE_STATIC.concat(PRECACHE_SCRIPTS.map(function (p) { return p + q; }));
  await Promise.all(list.map(async function (path) {
    try {
      var request = new Request(new URL(path, self.registration.scope).href, { cache: "reload" });
      var response = await fetch(request);
      if (response.ok && response.status === 200) await cache.put(request, wrap(response));
    } catch (error) {}
  }));
}

async function dropOldCaches() {
  var keys = await caches.keys();
  await Promise.all(keys.filter(function (key) {
    return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME;
  }).map(function (key) { return caches.delete(key); }));
}

self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(precache());
});

self.addEventListener("activate", function (event) {
  event.waitUntil(Promise.all([self.clients.claim(), dropOldCaches()]));
});


function isOrtPath(pathname) {
  try {
    return pathname.indexOf(new URL("ort/", self.registration.scope).pathname) === 0;
  } catch (error) {
    return false;
  }
}

function isModelPath(pathname) {
  try {
    return pathname.indexOf(new URL("models/", self.registration.scope).pathname) === 0;
  } catch (error) {
    return false;
  }
}

function isIconPath(pathname) {
  try {
    return pathname.indexOf(new URL("icons/", self.registration.scope).pathname) === 0;
  } catch (error) {
    return false;
  }
}

function isVersionedAsset(url, request) {
  if (request.mode === "navigate") return false;
  if (!CACHE_VERSION || CACHE_VERSION === "0") return false;
  return url.searchParams.get("v") === CACHE_VERSION;
}

function ensureIsolated(response) {
  if (!response || response.status !== 200 || response.type === "opaque" || response.type === "opaqueredirect") {
    return response;
  }
  var h = response.headers;
  if (h && h.get("Cross-Origin-Embedder-Policy") === "require-corp"
    && h.get("Cross-Origin-Opener-Policy") === "same-origin"
    && h.get("Cross-Origin-Resource-Policy") === "same-origin") {
    return response;
  }
  return wrap(response);
}

async function handle(request, cacheFirst, skipSwCache) {
  var cache = skipSwCache ? null : await caches.open(CACHE_NAME);
  if (cacheFirst && cache) {
    var hit = await cache.match(request);
    if (hit) return ensureIsolated(hit);
  }
  try {
    var response = await fetch(request);
    var shouldCache = !skipSwCache && cache && request.method === "GET" && response.status === 200 && response.type !== "opaque" && response.type !== "opaqueredirect";
    var cacheCopy = shouldCache ? response.clone() : null;
    var out = wrap(response);
    if (cacheCopy && out !== response) {
      cache.put(request, wrap(cacheCopy)).catch(function () {});
    }
    return out;
  } catch (error) {
    var cached = cache ? await cache.match(request, { ignoreSearch: true }) : null;
    if (!cached && cache && request.mode === "navigate") {
      cached = await cache.match(new URL("index.html", self.registration.scope).href, { ignoreSearch: true })
        || await cache.match(self.registration.scope, { ignoreSearch: true });
    }
    if (cached) return ensureIsolated(cached);
    console.error(error);
    return Response.error();
  }
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;

  var url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }

  if (url.origin !== self.location.origin) return;

  var iconFile = isIconPath(url.pathname);
  if (!iconFile && (request.destination === "video" || request.destination === "audio" || request.destination === "image")) return;
  if (request.headers && request.headers.has("range")) return;

  var cacheFirst = isOrtPath(url.pathname) || iconFile || isVersionedAsset(url, request);
  event.respondWith(handle(request, cacheFirst, isModelPath(url.pathname)));
});
