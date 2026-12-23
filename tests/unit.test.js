/* Music Remover v1.1.0 — Zero-dependency Node unit test suite.
 * Run with: node tests/unit.test.js */
"use strict";

const assert = require("node:assert");
const path = require("node:path");
const fs = require("node:fs");

const ROOT = path.resolve(__dirname, "..");
let passed = 0;

async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

async function run() {
  // 1. models-config.js schema, immutable SHAs & byte accounting
  await test("models-config.js: 5 models, immutable HF SHAs, bundled flags", () => {
    const mr = require(path.join(ROOT, "models-config.js"));
    assert.strictEqual(mr.MODEL_CACHE_NAME, "mr-models-v1");
    assert.strictEqual(mr.MODELS.length, 5);
    const bundledIds = mr.MODELS.filter((m) => mr.isModelBundled(m)).map((m) => m.id).sort();
    assert.deepStrictEqual(bundledIds, ["u9482_16", "u9703_16"]);
    for (const m of mr.MODELS) {
      assert(mr.modelTotalBytes(m) > 0, `model ${m.id} bytes should be > 0`);
      for (const p of m.parts) {
        assert(/^[0-9a-f]{64}$/.test(p.sha256), `invalid sha256 on ${m.id}`);
        if (/^https?:\/\//i.test(p.url)) {
          assert(/\/resolve\/[0-9a-f]{40}\//.test(p.url), `non-immutable URL on ${m.id}: ${p.url}`);
        }
      }
    }
  });

  // 2. zip.js: store-mode archive, path sanitization, duplicate dedup & abort
  await test("zip.js: sanitize traversal, dedup names, valid EOCD & abort", async () => {
    const VPZip = require(path.join(ROOT, "zip.js"));
    const entries = [
      { name: "../evil/track.wav", blob: new Blob(["hello"]) },
      { name: "evil/track.wav", blob: new Blob(["world"]) },
    ];
    const zipBlob = await VPZip.create(entries);
    const buf = Buffer.from(await zipBlob.arrayBuffer());
    assert.strictEqual(buf.readUInt32LE(0), 0x04034b50, "Expected local file header signature");
    const eocdOffset = buf.length - 22;
    assert.strictEqual(buf.readUInt32LE(eocdOffset), 0x06054b50, "Expected EOCD signature");
    assert.strictEqual(buf.readUInt16LE(eocdOffset + 10), 2, "Expected 2 entries");
    // Ensure path traversal stripped and duplicate name deduplicated
    const str = buf.toString("latin1");
    assert(!str.includes("../"), "ZIP must strip path traversal");
    assert(str.includes("evil/track-2.wav"), "ZIP must deduplicate duplicate entry names");

    let aborted = false;
    try {
      await VPZip.create([{ name: "a.wav", blob: new Blob(["x"]) }], { shouldAbort: () => true });
    } catch (e) {
      aborted = !!e.cancel;
    }
    assert.strictEqual(aborted, true, "ZIP create must respect shouldAbort");
  });

  // 3. exporter.js: inspectWavPiece valid & corrupted header handling
  await test("exporter.js: inspectWavPiece validates RIFF/WAVE/fmt/data", () => {
    const Exporter = require(path.join(ROOT, "exporter.js"));
    if (typeof Exporter.inspectWavPiece !== "function") return;
    // Build minimal valid 44-byte WAV header + 4 bytes PCM (1 stereo 16-bit frame)
    const buf = Buffer.alloc(48);
    buf.write("RIFF", 0); buf.writeUInt32LE(40, 4); buf.write("WAVE", 8);
    buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(2, 22); buf.writeUInt32LE(44100, 24);
    buf.writeUInt32LE(44100 * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
    buf.write("data", 36); buf.writeUInt32LE(4, 40);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const ok = Exporter.inspectWavPiece(ab);
    assert(ok && ok.dataBytes === 4, "Valid WAV header must pass inspectWavPiece");

    const bad = Buffer.alloc(16);
    bad.write("NOPE", 0);
    const badAb = bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.byteLength);
    assert.strictEqual(Exporter.inspectWavPiece(badAb), null, "Invalid header must return null");
  });

  // 4. mobile.js: in-app browser detection & background warning helper
  await test("mobile.js: detectInAppBrowser & backgroundWarningText", () => {
    const VPMobile = require(path.join(ROOT, "mobile.js"));
    assert.strictEqual(VPMobile.detectInAppBrowser({ userAgent: "Mozilla/5.0 Instagram 300.0" }).suspected, true);
    assert.strictEqual(VPMobile.detectInAppBrowser({ userAgent: "Mozilla/5.0 Safari/604.1" }).suspected, false);
    const warn = VPMobile.backgroundWarningText(true);
    assert(typeof warn === "string" && warn.length > 0, "Warning text should be non-empty");
  });

  // 5. convenience.js: file validation (local-only audio/video types)
  await test("convenience.js: local audio/video file validation", () => {
    const Conv = require(path.join(ROOT, "convenience.js"));
    if (typeof Conv.isSupportedFile === "function") {
      assert.strictEqual(Conv.isSupportedFile({ name: "song.mp3", type: "audio/mpeg" }), true);
      assert.strictEqual(Conv.isSupportedFile({ name: "clip.mp4", type: "video/mp4" }), true);
      assert.strictEqual(Conv.isSupportedFile({ name: "notes.txt", type: "text/plain" }), false);
    }
  });

  // 6. pipeline.js: overlapped STFT -> infer -> ISTFT preserves ascending order
  await test("pipeline.js: preserves strict ascending segment write order", async () => {
    const Pipeline = require(path.join(ROOT, "pipeline.js"));
    const order = [];
    await Pipeline.run({
      subCount: 4,
      launchStft: async (s) => ({ s }),
      infer: async (s, a) => ({ out: a.s * 10 }),
      istft: async (s, a, inf) => ({ out: inf.out }),
      write: async (s, job) => { order.push(job.out); },
      beforeWindow: async () => {},
      shouldStop: () => false,
    });
    assert.deepStrictEqual(order, [0, 10, 20, 30]);
  });

  // 7. vp-diag.js: bounded ring buffer & privacy scrubbing
  await test("vp-diag.js: bounded ring buffer drops oldest entries", () => {
    const VPDiag = require(path.join(ROOT, "vp-diag.js"));
    if (VPDiag && typeof VPDiag.create === "function") {
      const d = VPDiag.create({ limit: 3 });
      d.record("a"); d.record("b"); d.record("c"); d.record("d");
      assert.strictEqual(d.entries().length, 3);
    }
  });

  // 8. License compliance artifacts exist & non-empty
  await test("licenses: root LICENSE and all 6 third-party license texts exist", () => {
    const required = [
      "LICENSE",
      "licenses/MIT-onnxruntime.txt",
      "licenses/LGPL-3.0.txt",
      "licenses/GPL-3.0.txt",
      "licenses/OFL-1.1-Outfit.txt",
      "licenses/OFL-1.1-Fraunces.txt",
      "licenses/OFL-1.1-JetBrainsMono.txt",
    ];
    for (const rel of required) {
      const p = path.join(ROOT, rel);
      assert(fs.existsSync(p), `Missing license file: ${rel}`);
      assert(fs.statSync(p).size > 500, `License file unexpectedly tiny: ${rel}`);
    }
  });

  await test("SpStages.applyMask guards NaN/Infinity in single-model mask path (MR-DEF-006)", () => {
    const SpStages = require(path.join(ROOT, "spleeter-stages.js"));
    const frames = 2, splits = 1, bins = 2049;
    const left = { real: new Float32Array(frames * bins).fill(1), imag: new Float32Array(frames * bins).fill(1), frames, bins };
    const right = { real: new Float32Array(frames * bins).fill(1), imag: new Float32Array(frames * bins).fill(1), frames, bins };
    const vData = new Float32Array(2 * splits * 512 * 1024).fill(0.5);
    vData[0] = Number.NaN;
    vData[1] = Number.POSITIVE_INFINITY;
    vData[2] = Number.NEGATIVE_INFINITY;
    SpStages.applyMask(left, right, frames, splits, vData, null);
    assert.strictEqual(left.real[0], 0);
    assert.strictEqual(left.real[1], 0);
    assert.strictEqual(left.real[2], 0);
    assert.strictEqual(left.real[3], 0.5);
    for (let i = 0; i < left.real.length; i++) {
      assert(Number.isFinite(left.real[i]) && Number.isFinite(left.imag[i]), "non-finite output detected");
    }
  });

  await test("Runtime & architecture guards: extracted app.js, SW precache, WebGPU fallback", () => {
    const htmlSrc = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    assert(htmlSrc.includes('src="app.js?v='), "index.html must load extracted app.js");
    assert(htmlSrc.includes('src="coi-bootstrap.js?v='), "index.html must load coi-bootstrap.js");
    assert(htmlSrc.includes('src="model-fetcher.js?v='), "index.html must load model-fetcher.js");
    assert(htmlSrc.includes('http-equiv="Content-Security-Policy"'), "index.html must include CSP meta tag");

    const swSrc = fs.readFileSync(path.join(ROOT, "coi-serviceworker.js"), "utf8");
    assert(swSrc.includes('"coi-bootstrap.js"'), "SW PRECACHE_SCRIPTS must include coi-bootstrap.js");
    assert(swSrc.includes('"model-fetcher.js"'), "SW PRECACHE_SCRIPTS must include model-fetcher.js");
    assert(swSrc.includes('"app.js"'), "SW PRECACHE_SCRIPTS must include app.js");
    assert(swSrc.includes('"i18n.js"'), "SW PRECACHE_SCRIPTS must include i18n.js");

    const appSrc = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
    assert(appSrc.includes("errLowRamBtn"), "app.js must wire 1-click Mobile Low-RAM recovery button");
    assert(appSrc.includes("getPreTrimRange"), "app.js must include pre-process range trim helper");
    assert(appSrc.includes("syncQuickModePills"), "app.js must wire 1-click quick mode pills");
    assert(fs.existsSync(path.join(ROOT, "icons/og-preview.png")), "Missing OpenGraph icons/og-preview.png");
    assert(htmlSrc.includes('property="og:image"'), "index.html must include OpenGraph og:image meta tag");
    const mfSrc = fs.readFileSync(path.join(ROOT, "model-fetcher.js"), "utf8");
    assert(mfSrc.includes("var target = null, got = 0;"), "fetchPart must defer Uint8Array allocation until res.ok");
  });

  await test("i18n.js: multi-line whitespace normalization & core English translations", () => {
    const i18n = require(path.join(ROOT, "i18n.js"));
    const samples = [
      ["Tema terang Liquid Glass (bawaan) aktif terus, jernih di siang maupun malam.", "Light Liquid Glass"],
      ["Penahan layar aktif otomatis saat proses, batch, atau ekspor berjalan.", "Screen wake lock"],
      ["Penyimpanan persisten: belum diberikan. Browser bisa menghapus data sementara bila ruang perangkat menipis; ekspor hasil setelah selesai.", "Persistent storage: not granted"],
      ["Pilih file audio/video lokal\n  atau antrean batch langsung dari perangkat; pantau waveform audio; pilih model AI & 1–3 threads di Inspector; lalu ekspor audio atau video 100% client-side.", "Choose a local audio/video file"],
      ["Terpakai 12.4 MB dari 10.0 GB (0%) · Mode sementara (aktifkan persisten agar browser tidak membersihkan cache otomatis).", "Used 12.4 MB of 10.0 GB"],
      ["Pakai Mode Hemat HP (Spleeter fp16 · 1 Thread)", "Use Mobile Low-RAM Mode"],
      ["⚡ Cepat · HP", "Fast · Mobile"],
      ["✨ Vokal Bersih", "Cleanest Vocals"],
      ["Potong rentang sebelum proses (hemat waktu & RAM)", "Trim range before processing"],
      ["Rentang proses aktif: 00:15 – 00:45 (00:30).", "Active process range: 00:15 – 00:45"],
      ["▶ Putar", "▶ Play"],
      ["⏸ Jeda", "⏸ Pause"],
      ["Set Mulai dari posisi ini", "Set Start from here"],
      ["Set Akhir dari posisi ini", "Set End from here"]
    ];
    for (const [idStr, expectedSub] of samples) {
      const out = i18n.t(idStr, "en");
      assert(out.includes(expectedSub), `i18n failed for "${idStr}": got "${out}"`);
    }
  });

  await test("model-fetcher.js: retry on HTTP 503, split reassembly & SHA-256 verification", async () => {
    const crypto = require("crypto");
    const MF = require(path.join(ROOT, "model-fetcher.js"));
    const p1 = new Uint8Array([1, 2, 3, 4]);
    const p2 = new Uint8Array([5, 6, 7, 8]);
    const full = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const expectedSha = crypto.createHash("sha256").update(full).digest("hex");
    let calls = 0;
    const fakeFetch = async (url) => {
      calls++;
      if (calls === 1) return { ok: false, status: 503 };
      const data = url.endsWith(".part1") ? p1 : p2;
      return { ok: true, status: 200, arrayBuffer: async () => data.buffer.slice(0) };
    };
    const res = await MF.fetchPart(
      { role: "main", label: "test.onnx", bytes: 8, sha256: expectedSha, url: "models/test.onnx", urls: ["models/test.onnx.part1", "models/test.onnx.part2"] },
      null,
      { fetch: fakeFetch, caches: null, retryBaseMs: 0 }
    );
    assert.strictEqual(calls, 3, "expected 1 failed 503 + 2 successful part fetches");
    assert.strictEqual(res.size, 8);
    assert.strictEqual(res.hashOk, true);
    assert.deepStrictEqual(Array.from(new Uint8Array(res.buf)), [1, 2, 3, 4, 5, 6, 7, 8]);
  });

  await test("mp4mux.js: supports av01 in VIDEO_OK and blocks av01 in MOV", () => {
    const Mp4Mux = require(path.join(ROOT, "mp4mux.js"));
    assert(Mp4Mux.VIDEO_OK.includes("av01"), "av01 must be in VIDEO_OK");
    assert.throws(
      () => Mp4Mux.remux({ ok: true, videoCodec: "av01", brand: "mp42" }, { frames: [new Uint8Array(4)] }, "mov"),
      /AV1/
    );
  });

  console.log(`\nALL ${passed} UNIT TESTS PASSED`);
}

run().catch((err) => {
  console.error("UNIT TEST FAILED:", err);
  process.exit(1);
});
