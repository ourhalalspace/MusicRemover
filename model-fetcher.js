/* Music Remover v1.1.0 — Model Integrity, Retry Download & Cache Storage Module.
 * Classic browser + Node CommonJS compatible (zero build step). */
(function (root) {
  "use strict";

  async function sha256(buf) {
    var cryptoObj = (typeof self !== "undefined" && self.crypto) || (typeof globalThis !== "undefined" && globalThis.crypto) || (typeof require === "function" && typeof module !== "undefined" ? require("crypto").webcrypto : null);
    if (!cryptoObj || !cryptoObj.subtle || typeof cryptoObj.subtle.digest !== "function") {
      throw new Error("Verifikasi integritas model memerlukan koneksi aman (HTTPS atau localhost). Buka MusicRemover melalui HTTPS untuk melanjutkan.");
    }
    var d = await cryptoObj.subtle.digest("SHA-256", buf);
    var u = new Uint8Array(d), s = "";
    for (var i = 0; i < u.length; i++) s += u[i].toString(16).padStart(2, "0");
    return s;
  }

  async function saveModelToCache(part, buf, opts) {
    opts = opts || {};
    var cacheName = opts.cacheName || (root.MRModels && root.MRModels.MODEL_CACHE_NAME) || "mr-models-v1";
    var cachesObj = opts.caches || (typeof self !== "undefined" ? self.caches : null);
    if (!cachesObj) return { ok: false, why: "Cache Storage tidak tersedia di browser ini" };
    try {
      if (typeof navigator !== "undefined" && navigator.storage && navigator.storage.persist) {
        try { await navigator.storage.persist(); } catch (persistError) {}
      }
      var box = await cachesObj.open(cacheName);
      await box.put(part.url, new Response(buf, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream", "Content-Length": String(buf.byteLength) }
      }));
      var stored = await box.match(part.url);
      if (!stored) throw new Error("entri cache tidak ditemukan setelah ditulis");
      return { ok: true };
    } catch (putError) {
      try { var bad = await cachesObj.open(cacheName); await bad.delete(part.url); } catch (e) {}
      return { ok: false, why: (putError && putError.message) || String(putError) };
    }
  }

  async function fetchPart(part, signal, opts) {
    opts = opts || {};
    var cacheName = opts.cacheName || (root.MRModels && root.MRModels.MODEL_CACHE_NAME) || "mr-models-v1";
    var cachesObj = opts.caches !== undefined ? opts.caches : (typeof self !== "undefined" ? self.caches : null);
    var fetchFn = opts.fetch || (typeof fetch === "function" ? fetch : null);
    var setStatus = typeof opts.setStatus === "function" ? opts.setStatus : function () {};
    var setBar = typeof opts.setBar === "function" ? opts.setBar : function () {};
    var appendWarn = typeof opts.appendWarn === "function" ? opts.appendWarn : function () {};
    var maxAttempts = opts.maxAttempts > 0 ? opts.maxAttempts : 3;
    var retryBaseMs = typeof opts.retryBaseMs === "number" ? opts.retryBaseMs : 1000;
    var verifyHash = typeof opts.sha256 === "function" ? opts.sha256 : sha256;

    var buf = null, cache = null, cacheHit = false, alreadyVerified = false;
    if (cachesObj) {
      try {
        var box = await cachesObj.open(cacheName);
        var hit = await box.match(part.url);
        if (hit) {
          buf = await hit.arrayBuffer();
          cache = box;
          cacheHit = true;
          setStatus("Memeriksa cache: " + part.label);
        }
      } catch (cacheReadError) { buf = null; cache = null; cacheHit = false; }
    }

    async function verify(data) {
      setStatus("Memeriksa ukuran dan SHA-256 " + part.label + "…");
      setBar(null);
      var sha = await verifyHash(data);
      return { sizeOk: data.byteLength === part.bytes, hashOk: sha === part.sha256 };
    }

    if (buf) {
      var cachedCheck = await verify(buf);
      if (signal && signal.aborted) throw new DOMException("Persiapan model dibatalkan.", "AbortError");
      if (!cachedCheck.sizeOk || !cachedCheck.hashOk) {
        try { if (cache) await cache.delete(part.url); } catch (e) {}
        buf = null; cacheHit = false;
        appendWarn("Cache model " + part.label + " tidak cocok dan telah dibuang. Mengunduh ulang dari sumber.");
      } else {
        alreadyVerified = true;
      }
    }

    if (!buf) {
      if (!fetchFn) throw new Error("API fetch tidak tersedia untuk mengunduh model.");
      var urls = (Array.isArray(part.urls) && part.urls.length) ? part.urls : [part.url];
      var target = null, got = 0;
      try {
        for (var uIdx = 0; uIdx < urls.length; uIdx++) {
          var segStart = got;
          var segDone = false;
          for (var attempt = 1; attempt <= maxAttempts && !segDone; attempt++) {
            got = segStart;
            if (signal && signal.aborted) throw new DOMException("Unduhan dibatalkan.", "AbortError");
            var fetchOpts = /^https?:\/\//i.test(urls[uIdx])
              ? { signal: signal, mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" }
              : { signal: signal };
            try {
              var res = await fetchFn(urls[uIdx], fetchOpts);
              if (!res || !res.ok) {
                var status = res ? res.status : 0;
                var httpErr = new Error("Unduh gagal HTTP " + status + " untuk " + part.label + (urls.length > 1 ? " (bagian " + (uIdx + 1) + "/" + urls.length + ")" : ""));
                httpErr.retryable = (status === 429 || status >= 500 || status === 0);
                throw httpErr;
              }
              if (!target) target = new Uint8Array(part.bytes);
              if (!res.body || !res.body.getReader) {
                var chunk = new Uint8Array(await res.arrayBuffer());
                if (got + chunk.byteLength > part.bytes) {
                  var ovErr = new Error("Ukuran unduhan " + part.label + " melebihi ukuran resmi " + part.bytes + " byte; dihentikan.");
                  ovErr.noRetry = true;
                  throw ovErr;
                }
                target.set(chunk, got);
                got += chunk.byteLength;
                chunk = null;
                setStatus("Mengunduh " + part.label + "… " + Math.min(100, Math.round(got / part.bytes * 100)) + "%");
                setBar(got / part.bytes);
              } else {
                var rd = res.body.getReader();
                try {
                  for (;;) {
                    if (signal && signal.aborted) throw new DOMException("Unduhan dibatalkan.", "AbortError");
                    var step = await rd.read();
                    if (step.done) break;
                    if (!step.value || !step.value.byteLength) continue;
                    if (got + step.value.byteLength > part.bytes) {
                      var ovErr2 = new Error("Ukuran unduhan " + part.label + " melebihi ukuran resmi " + part.bytes + " byte; stream dihentikan.");
                      ovErr2.noRetry = true;
                      throw ovErr2;
                    }
                    target.set(step.value, got);
                    got += step.value.byteLength;
                    setStatus("Mengunduh " + part.label + "… " + Math.min(100, Math.round(got / part.bytes * 100)) + "%");
                    setBar(got / part.bytes);
                  }
                } catch (rdErr) {
                  try { await rd.cancel(); } catch (e) {}
                  throw rdErr;
                } finally { try { rd.releaseLock(); } catch (e) {} }
              }
              segDone = true;
            } catch (segErr) {
              var aborted = (signal && signal.aborted) || (segErr && segErr.name === "AbortError");
              var canRetry = !aborted && !(segErr && segErr.noRetry) && (segErr && segErr.retryable !== false) && attempt < maxAttempts;
              if (!canRetry) throw segErr;
              var waitMs = attempt * retryBaseMs;
              setStatus("Koneksi terputus saat mengunduh " + part.label + "; mencoba ulang (" + (attempt + 1) + "/" + maxAttempts + ")…");
              if (waitMs > 0) await new Promise(function (resolve) { setTimeout(resolve, waitMs); });
            }
          }
        }
        if (!target || got !== part.bytes) throw new Error("Ukuran unduhan " + part.label + " tidak lengkap: " + got + " dari " + part.bytes + " byte.");
      } catch (err) {
        target = null;
        throw err;
      }
      buf = target.buffer;
      target = null;
    }

    setStatus("Memvalidasi model " + part.label + "…");
    var check = alreadyVerified ? { sizeOk: true, hashOk: true } : await verify(buf);
    if (signal && signal.aborted) throw new DOMException("Persiapan model dibatalkan.", "AbortError");
    if (!check.sizeOk || !check.hashOk) {
      if (cacheHit && cache) { try { await cache.delete(part.url); } catch (e) {} }
      var issues = [];
      if (!check.sizeOk) issues.push("ukuran " + buf.byteLength + " byte, seharusnya " + part.bytes);
      if (!check.hashOk) issues.push("SHA-256 tidak cocok");
      throw new Error("Model " + part.label + " ditolak: " + issues.join("; ") + ". Model tidak akan dimuat ke Worker atau disimpan ke cache.");
    }

    if (!cacheHit) {
      setStatus("Menyimpan " + part.label + " ke cache browser…");
      setBar(null);
      var saved = await saveModelToCache(part, buf, { cacheName: cacheName, caches: cachesObj });
      if (signal && signal.aborted) throw new DOMException("Persiapan model dibatalkan.", "AbortError");
      if (!saved.ok) appendWarn("Model " + part.label + " tidak bisa disimpan ke cache browser (" + saved.why + "), jadi akan diunduh lagi lain kali. Model tetap dipakai untuk sesi ini.");
    }

    return { role: part.role, buf: buf, size: buf.byteLength, sizeOk: true, hashOk: true, label: part.label };
  }

  var api = {
    sha256: sha256,
    saveModelToCache: saveModelToCache,
    fetchPart: fetchPart
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MRModelFetcher = api;
})(typeof self !== "undefined" ? self : this);
