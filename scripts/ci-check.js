#!/usr/bin/env node
"use strict";

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function sha256Buffers(bufs) {
  const h = crypto.createHash("sha256");
  for (const b of bufs) h.update(b);
  return h.digest("hex");
}

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("PASS:", name);
}

// 1. JavaScript syntax validation
check("1. JS syntax validation", () => {
  const jsFiles = fs.readdirSync(ROOT).filter((f) => f.endsWith(".js"));
  assert(jsFiles.length > 0, "No root .js files found");
  for (const f of jsFiles) {
    execFileSync(process.execPath, ["--check", path.join(ROOT, f)], { stdio: "pipe" });
  }
});

// 2. Inline <script> syntax validation
check("2. Inline script syntax validation", () => {
  const html = read("index.html");
  const rx = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m, count = 0;
  while ((m = rx.exec(html)) !== null) {
    count++;
    const tmp = path.join(os.tmpdir(), `mr-inline-${count}-${process.pid}.js`);
    fs.writeFileSync(tmp, m[1], "utf8");
    try {
      execFileSync(process.execPath, ["--check", tmp], { stdio: "pipe" });
    } finally {
      fs.unlinkSync(tmp);
    }
  }
  assert(count >= 1, "Expected inline scripts in index.html");
});

// 3. DSP self-test
check("3. DSP self-test", () => {
  const Dsp = require(path.join(ROOT, "dsp.js"));
  const res = Dsp.selfTest();
  assert(typeof res === "string" && res.includes("mdx-identitas"), "Unexpected Dsp.selfTest output: " + res);
});

// 4. Spleeter identity reconstruction & split-path equivalence
check("4. Spleeter identity reconstruction", () => {
  const SpStages = require(path.join(ROOT, "spleeter-stages.js"));
  const n = 44100;
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / 44100);
    R[i] = 0.35 * Math.cos((2 * Math.PI * 330 * i) / 44100);
  }
  const an1 = SpStages.analyze(L, R);
  const v = new Float32Array(an1.mag.length).fill(1.0);
  const g = new Float32Array(an1.mag.length).fill(0.0);
  const out1 = SpStages.synthesize(an1.left, an1.right, an1.frames, an1.splits, v, g, n);

  const an2 = SpStages.analyze(L, R);
  SpStages.applyMask(an2.left, an2.right, an2.frames, an2.splits, v, g);
  const out2 = SpStages.istftTrim(an2.left, an2.right, an2.frames, n);

  let maxDiff = 0, maxErr = 0;
  for (let i = 4096; i < n - 4096; i++) {
    maxDiff = Math.max(maxDiff, Math.abs(out1.l[i] - out2.l[i]), Math.abs(out1.r[i] - out2.r[i]));
    maxErr = Math.max(maxErr, Math.abs(out2.l[i] - L[i]), Math.abs(out2.r[i] - R[i]));
  }
  assert.strictEqual(maxDiff, 0, "Split Spleeter path diverged from synthesize");
  assert(maxErr < 1e-6, "Spleeter interior identity error too large: " + maxErr);
});

// 5. Asset-version consistency
check("5. Asset-version consistency", () => {
  const html = read("index.html");
  const m = html.match(/var\s+ASSET_V\s*=\s*"([^"]+)"/);
  assert(m, "ASSET_V not found in index.html");
  const v = m[1];
  const qMatches = html.match(/\?v=(\d+)/g) || [];
  assert(qMatches.length > 0, "No ?v= query strings found in index.html");
  for (const q of qMatches) {
    assert.strictEqual(q, `?v=${v}`, `Mismatched asset query ${q} (expected ?v=${v})`);
  }
  for (const wf of ["worker.js", "dsp-worker.js"]) {
    const src = read(wf);
    assert(src.includes(`"?v=${v}"`), `${wf} missing fallback "?v=${v}"`);
  }
  const verTxt = read("VERSION.txt").trim();
  assert(verTxt.includes("1.0.1"), `Unexpected VERSION.txt: ${verTxt}`);
});

// 6. Service-worker precache consistency
check("6. Service-worker precache consistency", () => {
  const sw = read("coi-serviceworker.js");
  const arrays = [...sw.matchAll(/var\s+PRECACHE_(?:STATIC|SCRIPTS)\s*=\s*\[([\s\S]*?)\];/g)];
  assert.strictEqual(arrays.length, 2, "Expected PRECACHE_STATIC and PRECACHE_SCRIPTS");
  for (const arr of arrays) {
    const items = [...arr[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    for (const item of items) {
      if (item === "./") continue;
      assert(fs.existsSync(path.join(ROOT, item)), `Precached file missing: ${item}`);
    }
  }
  assert(!sw.includes("fraunces-latin-wght-italic.woff2"), "Unused italic font still in SW precache");
});

// 7, 8, 9. Bundled & split model byte-length and SHA-256 verification
check("7-9. Bundled & split model byte-length and SHA-256 verification", () => {
  const { MODELS, isModelBundled } = require(path.join(ROOT, "models-config.js"));
  assert.strictEqual(MODELS.length, 7, "Expected 7 models in MRModels.MODELS");
  let bundledCount = 0, splitCount = 0;
  for (const model of MODELS) {
    for (const part of model.parts) {
      if (!isModelBundled(model)) {
        assert(!part.url.includes("/resolve/main/"), `Mutable HF URL found: ${part.url}`);
        assert(/\/resolve\/[0-9a-f]{40}\//.test(part.url), `External URL not pinned to 40-char SHA: ${part.url}`);
        continue;
      }
      bundledCount++;
      if (Array.isArray(part.urls) && part.urls.length > 0) {
        splitCount++;
        const bufs = part.urls.map((u) => fs.readFileSync(path.join(ROOT, u)));
        const total = bufs.reduce((s, b) => s + b.length, 0);
        assert.strictEqual(total, part.bytes, `Split byte mismatch for ${part.label}`);
        assert.strictEqual(sha256Buffers(bufs), part.sha256, `Split SHA-256 mismatch for ${part.label}`);
      } else {
        const buf = fs.readFileSync(path.join(ROOT, part.url));
        assert.strictEqual(buf.length, part.bytes, `Byte mismatch for ${part.label}`);
        assert.strictEqual(sha256Buffers([buf]), part.sha256, `SHA-256 mismatch for ${part.label}`);
      }
    }
  }
  assert.strictEqual(bundledCount, 3, "Expected 3 bundled models");
  assert.strictEqual(splitCount, 1, "Expected 1 split bundled model (kim16)");
});

// 10. Local asset path validation
check("10. Local asset path validation", () => {
  const html = read("index.html");
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const raw = m[1];
    if (/^(?:https?:|data:|mailto:|#)/i.test(raw)) continue;
    const clean = raw.split("?")[0].split("#")[0];
    if (!clean) continue;
    assert(fs.existsSync(path.join(ROOT, clean)), `Missing local asset referenced in index.html: ${clean}`);
  }
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.strictEqual(manifest.theme_color, "#e7eff9", "manifest theme_color mismatch");
  assert.strictEqual(manifest.background_color, "#e7eff9", "manifest background_color mismatch");
  for (const icon of manifest.icons || []) {
    assert(fs.existsSync(path.join(ROOT, icon.src)), `Missing manifest icon: ${icon.src}`);
  }
});

// 11. Worker import path validation
check("11. Worker import path validation", () => {
  for (const wf of ["worker.js", "dsp-worker.js", "encoder.js"]) {
    const src = read(wf);
    for (const m of src.matchAll(/importScripts\("([^"]+)"/g)) {
      const target = m[1].split("?")[0];
      assert(fs.existsSync(path.join(ROOT, target)), `Missing importScripts target ${target} in ${wf}`);
    }
  }
  assert(fs.existsSync(path.join(ROOT, "lib/lame.min.js")), "Missing local lib/lame.min.js");
  assert(fs.existsSync(path.join(ROOT, "ort/ort.wasm.min.js")), "Missing local ort/ort.wasm.min.js");
  assert(fs.existsSync(path.join(ROOT, "ort/ort.webgpu.min.js")), "Missing local ort/ort.webgpu.min.js");
});

// 12. Obsolete caches, stale versions, CDN fallbacks, mutable URLs, and unsafe innerHTML
check("12. Obsolete cache names, stale versions, CDN & innerHTML scan", () => {
  const filesToScan = ["index.html", "coi-serviceworker.js", "worker.js", "dsp-worker.js", "encoder.js", "exporter.js", "models-config.js", "studio-ui.js"];
  const forbidden = ["pemutar-fase", "vp-video-translator", "cdn.jsdelivr.net", "/resolve/main/", "?v=1321", "?v=100"];
  for (const f of filesToScan) {
    const src = read(f);
    for (const token of forbidden) {
      assert(!src.includes(token), `Forbidden token "${token}" found in ${f}`);
    }
  }
  assert(!read("index.html").includes("innerHTML"), "innerHTML found in index.html");
  assert(!read("studio-ui.js").includes("innerHTML"), "innerHTML found in studio-ui.js");
});

console.log(`\nALL ${passed} CI CHECKS PASSED`);
