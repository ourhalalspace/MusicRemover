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
  "theme.js", "coi-bootstrap.js", "app.js", "vp-diag.js", "media-coordinator.js", "studio-ui.js", "styles/fonts.css", "styles/studio.css", "styles/liquid-glass.css",
  "models-config.js", "model-fetcher.js", "exporter.js", "mp4mux.js", "zip.js", "vp9webm.js", "mobile.js", "convenience.js",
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

var precacheFailed = [];
async function precache() {
  var cache = await caches.open(CACHE_NAME);
  var q = CACHE_VERSION && CACHE_VERSION !== "0" ? "?v=" + encodeURIComponent(CACHE_VERSION) : "";
  var list = PRECACHE_STATIC.concat(PRECACHE_SCRIPTS.map(function (p) { return p + q; }));
  var failed = [];
  await Promise.all(list.map(async function (path) {
    try {
      var request = new Request(new URL(path, self.registration.scope).href, { cache: "reload" });
      var response = await fetch(request);
      if (response.ok && response.status === 200) {
        await cache.put(request, wrap(response));
      } else {
        failed.push(path);
      }
    } catch (error) {
      failed.push(path);
    }
  }));
  precacheFailed = failed;
  if (failed.length) {
    try { console.warn("[SW] Precache tidak lengkap (" + failed.length + " berkas):", failed.join(", ")); } catch (e) {}
  }
}

/* Latar belakang: cache binary WASM inti (11 MB) bila kuota lega agar PWA siap offline sejak kunjungan pertama. */
async function warmOfflineWasm() {
  try {
    var cache = await caches.open(CACHE_NAME);
    var wasmUrl = new URL("ort/ort-wasm-simd-threaded.wasm", self.registration.scope).href;
    var existing = await cache.match(wasmUrl);
    if (existing) return;
    if (self.navigator && self.navigator.storage && typeof self.navigator.storage.estimate === "function") {
      var est = await self.navigator.storage.estimate();
      var avail = (est && typeof est.quota === "number" && typeof est.usage === "number") ? (est.quota - est.usage) : 0;
      if (avail > 0 && avail < 100 * 1024 * 1024) return;
    }
    var req = new Request(wasmUrl);
    var res = await fetch(req);
    if (res.ok && res.status === 200) await cache.put(req, wrap(res));
  } catch (e) {}
}

async function dropOldCaches() {
  var keys = await caches.keys();
  await Promise.all(keys.filter(function (key) {
    return key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME;
  }).map(function (key) { return caches.delete(key); }));
}

self.addEventListener("install", function (event) {
  /* Aktivasi langsung hanya pada pemasangan pertama; bila sudah ada SW aktif, tunggu konfirmasi SKIP_WAITING
     supaya tab yang sedang memproses audio tidak kehilangan cache versi lama di tengah jalan. */
  if (!self.registration || !self.registration.active) {
    self.skipWaiting();
  }
  event.waitUntil(precache());
});

self.addEventListener("message", function (event) {
  var data = event && event.data;
  if (data && data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function notifyClientsUpdated() {
  try {
    var list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (var i = 0; i < list.length; i++) {
      try {
        list[i].postMessage({
          type: "SW_UPDATED",
          version: CACHE_VERSION,
          precacheFailedCount: precacheFailed.length
        });
      } catch (e) {}
    }
  } catch (e) {}
}

self.addEventListener("activate", function (event) {
  event.waitUntil(
    Promise.all([self.clients.claim(), dropOldCaches()])
      .then(notifyClientsUpdated)
      .then(function () { warmOfflineWasm(); })
  );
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

var OPFS_DIR = "musicremover-v1";
var OPFS_STREAM_CHUNK = 2 * 1024 * 1024;

function parseOpfsStreamName(pathname) {
  try {
    var prefix = new URL("opfs-stream/", self.registration.scope).pathname;
    if (pathname.indexOf(prefix) !== 0) return null;
    var name = pathname.slice(prefix.length);
    if (name === "__ping__") return "__ping__";
    if (/^vokal-\d{2,4}\.wav$/.test(name)) return name;
    return null;
  } catch (error) {
    return null;
  }
}

function parseByteRange(rangeHeader, total) {
  if (!rangeHeader || !(total > 0)) return null;
  var m = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHeader).trim());
  if (!m) return { invalid: true };
  var start, end;
  if (m[1] === "" && m[2] === "") return { invalid: true };
  if (m[1] === "") {
    var suffix = parseInt(m[2], 10);
    if (!(suffix > 0)) return { invalid: true };
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === "" ? (total - 1) : parseInt(m[2], 10);
    if (!isFinite(start) || !isFinite(end) || start < 0 || start >= total || end < start) {
      return { invalid: true };
    }
    if (end >= total) end = total - 1;
  }
  if (end - start + 1 > OPFS_STREAM_CHUNK) {
    end = Math.min(total - 1, start + OPFS_STREAM_CHUNK - 1);
  }
  return { start: start, end: end };
}

async function handleOpfsStream(request, name) {
  var baseHeaders = {
    "Cache-Control": "no-store",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-MR-OPFS-Stream": "1"
  };
  if (name === "__ping__") {
    return new Response(null, { status: 204, headers: baseHeaders });
  }
  try {
    if (!self.navigator || !self.navigator.storage || typeof self.navigator.storage.getDirectory !== "function") {
      return new Response("OPFS unavailable", { status: 404, headers: baseHeaders });
    }
    var root = await self.navigator.storage.getDirectory();
    var dir = await root.getDirectoryHandle(OPFS_DIR, { create: false });
    var fh = await dir.getFileHandle(name, { create: false });
    var file = await fh.getFile();
    var total = file.size;
    if (!(total > 0)) {
      return new Response("Empty audio", { status: 404, headers: baseHeaders });
    }
    var mediaHeaders = Object.assign({
      "Content-Type": "audio/wav",
      "Accept-Ranges": "bytes"
    }, baseHeaders);
    if (request.method === "HEAD") {
      mediaHeaders["Content-Length"] = String(total);
      return new Response(null, { status: 200, headers: mediaHeaders });
    }
    var rangeHeader = request.headers ? request.headers.get("range") : null;
    if (rangeHeader) {
      var r = parseByteRange(rangeHeader, total);
      if (!r || r.invalid) {
        mediaHeaders["Content-Range"] = "bytes */" + total;
        return new Response(null, { status: 416, headers: mediaHeaders });
      }
      var sliceBuf = await file.slice(r.start, r.end + 1).arrayBuffer();
      mediaHeaders["Content-Range"] = "bytes " + r.start + "-" + (r.start + sliceBuf.byteLength - 1) + "/" + total;
      mediaHeaders["Content-Length"] = String(sliceBuf.byteLength);
      return new Response(sliceBuf, { status: 206, headers: mediaHeaders });
    }
    mediaHeaders["Content-Length"] = String(total);
    var body = typeof file.stream === "function" ? file.stream() : file;
    return new Response(body, { status: 200, headers: mediaHeaders });
  } catch (error) {
    return new Response("Not found", { status: 404, headers: baseHeaders });
  }
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET" && request.method !== "HEAD") return;
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;

  var url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }

  if (url.origin !== self.location.origin) return;

  var opfsName = parseOpfsStreamName(url.pathname);
  if (opfsName) {
    event.respondWith(handleOpfsStream(request, opfsName));
    return;
  }

  if (request.method !== "GET") return;

  var iconFile = isIconPath(url.pathname);
  if (!iconFile && (request.destination === "video" || request.destination === "audio" || request.destination === "image")) return;
  if (request.headers && request.headers.has("range")) return;

  var cacheFirst = isOrtPath(url.pathname) || iconFile || isVersionedAsset(url, request);
  event.respondWith(handle(request, cacheFirst, isModelPath(url.pathname)));
});
