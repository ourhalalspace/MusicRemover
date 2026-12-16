/* Worker encoder MP3. Menggunakan lib/lame.min.js lokal saja (tanpa fallback CDN eksternal). */
"use strict";
var LAME_LOCAL = new URL("lib/lame.min.js", self.location.href).href;
var COALESCE_BYTES = 4 * 1024 * 1024;
var loaded = false, enc = null, out = [], outBytes = 0;
var scratchL = null, scratchR = null;

function coalesceOut(force) {
  if (!out.length) return;
  if (!force && outBytes < COALESCE_BYTES) return;
  if (out.length > 1) {
    out = [new Blob(out, { type: "audio/mpeg" })];
  }
  outBytes = 0;
}

onmessage = function (e) {
  var m = e ? e.data : null;
  if (!m || typeof m !== "object" || typeof m.op !== "string") return;
  try {
    if (m.op === "init") {
      if (!loaded) {
        try {
          importScripts(LAME_LOCAL);
        } catch (err) {
          throw new Error("Encoder MP3 lokal (lib/lame.min.js) gagal dimuat. Muat ulang halaman atau bersihkan cache aplikasi. " + ((err && err.message) || err || ""));
        }
        loaded = true;
      }
      if (typeof lamejs === "undefined" || !lamejs.Mp3Encoder) throw new Error("lamejs tidak ditemukan setelah dimuat");
      var sr = Number(m.sr) || 44100;
      var kbps = Number(m.kbps) || 192;
      if (!isFinite(sr) || sr <= 0 || !isFinite(kbps) || kbps <= 0) throw new Error("Parameter encoder MP3 tidak valid.");
      enc = new lamejs.Mp3Encoder(2, sr, kbps);
      out = [];
      outBytes = 0;
      postMessage({ op: "ok" });
    } else if (m.op === "push") {
      if (!enc) throw new Error("Encoder MP3 belum diinisialisasi");
      if (!(m.buf instanceof ArrayBuffer)) throw new Error("Buffer PCM MP3 tidak valid.");
      var a = new Int16Array(m.buf);
      var n = a.length >> 1;
      if (!scratchL || scratchL.length < n) {
        scratchL = new Int16Array(n);
        scratchR = new Int16Array(n);
      }
      var l = scratchL, r = scratchR;
      for (var i = 0; i < n; i++) { l[i] = a[i * 2]; r[i] = a[i * 2 + 1]; }
      for (var j = 0; j < n; j += 1152) {
        var e2 = Math.min(n, j + 1152);
        var o = enc.encodeBuffer(l.subarray(j, e2), r.subarray(j, e2));
        if (o && o.length) {
          var u = new Uint8Array(o);
          out.push(u);
          outBytes += u.byteLength;
        }
      }
      coalesceOut(false);
      postMessage({ op: "ok" });
    } else if (m.op === "finish") {
      if (!enc) throw new Error("Encoder MP3 belum diinisialisasi");
      var f = enc.flush();
      if (f && f.length) {
        var uf = new Uint8Array(f);
        out.push(uf);
        outBytes += uf.byteLength;
      }
      var blob = new Blob(out, { type: "audio/mpeg" });
      out = []; outBytes = 0; enc = null; scratchL = null; scratchR = null;
      postMessage({ op: "done", blob: blob });
    } else if (m.op === "abort") {
      out = []; outBytes = 0; enc = null; scratchL = null; scratchR = null;
      postMessage({ op: "ok" });
    } else {
      throw new Error("Operasi encoder MP3 tidak dikenal: " + m.op);
    }
  } catch (err) {
    out = []; outBytes = 0; enc = null; scratchL = null; scratchR = null;
    postMessage({ op: "err", message: String((err && err.message) || err) });
  }
};
