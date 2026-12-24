/* Worker inferensi v2. WASM (bawaan) atau WebGPU (opsional, dari saklar di UI). Satu model tetap dimuat.
   Bundel ONNX Runtime dimuat saat init: ort.webgpu.min.js bila WebGPU diminta dan tersedia, selain itu ort.wasm.min.js.
   Worker dibuat ulang setiap saklar WebGPU berubah, jadi satu Worker hanya memuat satu bundel.
   Setiap pesan runRange memproses satu jendela pendek dan mengembalikan
   hanya sampel [outStart, outStart+outLen) pada garis waktu berkas.
   MDX memakai indeks chunk global (kelipatan GEN) supaya sambungan
   batas bagian global menjaga hasil konsisten melintasi pecahan yang dipilih.
   Spleeter memakai STFT yang awalnya kelipatan hop dari sampel 0.
   proxy ORT mati. Thread dibaca dari ort.env.wasm.numThreads setelah sesi. */
var _wq = ""; try { _wq = new URL(self.location.href).search || ""; } catch (e) {}
var _qv = _wq || "?v=112";
importScripts("dsp.js" + _qv);
importScripts("spleeter-stages.js" + _qv);
/* Runtime ONNX: hanya memakai berkas lokal di ort/ (tanpa fallback CDN eksternal). */
var ORT_LOCAL = new URL("ort/", self.location.href).href;
var ORT_BASE = ORT_LOCAL;
var ortSource = "belum dimuat";
function importOrt(file) {
  try {
    importScripts(ORT_LOCAL + file);
    ORT_BASE = ORT_LOCAL;
    ortSource = "lokal";
  } catch (e) {
    throw new Error("Gagal memuat runtime ONNX lokal (" + file + "). Muat ulang halaman atau bersihkan cache aplikasi. " + ((e && e.message) || e || ""));
  }
}
var useGpu = false;
var isMobile = false;
var gpuState = { requested: false, note: "" };
var currentBackend = "wasm";
var sessions = [];
var kind = null;
var cfg = null;
var modelBytes = 0;
var threadsRequested = 1;
var cancelFlag = false;
var msgSeq = 0;
var cancelAtSeq = 0;
var opQueue = Promise.resolve();
var currentStage = "inisialisasi worker";
/* Cache satu chunk MDX (10.19.3): chunk di batas dua jendela runRange dipakai ulang, bukan dihitung dua kali.
   Hanya aktif bila pesan membawa runId (satu nilai per proses), dan dikosongkan bila sesi berubah. */
var chunkCache = null;
var seqLoadState = null;

function formatOomMessage(e) {
  var raw = (e && (e.message || String(e))) || "Error tidak dikenal";
  if (/out of memory|memory access out of bounds|allocation failed|oom/i.test(raw) && !/kehabisan memori saat/i.test(raw)) {
    var runtimeLabel = currentBackend === "webgpu" ? "WebGPU/WASM" : "WASM";
    return runtimeLabel + " kehabisan memori saat " + currentStage + ". Tutup tab/aplikasi lain, lalu muat ulang halaman dan coba lagi. Model dan presisi tidak diturunkan. Detail: " + raw;
  }
  return raw;
}

function isWebGpuLossMessage(raw) {
  return currentBackend === "webgpu" && /device\s*lost|gpu.*lost|context.*lost|adapter.*lost|webgpu.*abort/i.test(raw || "");
}

function fail(e) {
  var msg = formatOomMessage(e);
  var gpuLost = isWebGpuLossMessage(msg);
  if (gpuLost && !/Sesi WebGPU terhenti/i.test(msg)) {
    msg = "Sesi WebGPU terhenti atau dilepas oleh sistem (mis. saat layar mati atau tab di latar belakang). Pecahan yang sudah selesai tetap aman. Detail: " + msg;
  }
  self.postMessage({
    op: "error",
    message: msg,
    stack: (e && e.stack) || "",
    cancel: !!(e && e.cancel),
    stage: currentStage,
    webgpuDeviceLost: gpuLost
  });
}

function checkCancel() {
  if (!cancelFlag) return;
  var e = new Error("Dihentikan.");
  e.cancel = true;
  throw e;
}

function beginOpCancelState(mySeq) {
  if (cancelAtSeq >= mySeq) {
    cancelFlag = true;
    checkCancel();
  }
  cancelFlag = false;
}

function envInfo() {
  return {
    isolated: !!self.crossOriginIsolated,
    sab: typeof SharedArrayBuffer === "function",
    requested: threadsRequested,
    envThreads: ort.env.wasm.numThreads,
    hw: (navigator.hardwareConcurrency || 1),
    webgpuRequested: gpuState.requested,
    webgpuNote: gpuState.note,
    ortSource: ortSource
  };
}

self.onmessage = function (ev) {
  var m = ev ? ev.data : null;
  if (!m || typeof m !== "object" || typeof m.op !== "string") return;
  if (m.op === "cancel") {
    cancelFlag = true;
    cancelAtSeq = msgSeq;
    return;
  }
  var mySeq = ++msgSeq;
  opQueue = opQueue.then(function () {
    if (m.op === "init") return onInit(m, mySeq);
    if (m.op === "load") {
      if (!Array.isArray(m.parts)) throw new Error("Payload load model tidak valid.");
      return onLoad(m, mySeq);
    }
    if (m.op === "loadBegin") return onLoadBegin(m, mySeq);
    if (m.op === "loadPart") {
      if (!m.part || !m.part.buf) throw new Error("Payload loadPart tidak valid.");
      return onLoadPart(m, mySeq);
    }
    if (m.op === "loadCommit") return onLoadCommit(mySeq);
    if (m.op === "runRange") {
      if (!m.l || !m.r) throw new Error("Payload runRange tidak lengkap.");
      return onRunRange(m, mySeq);
    }
    if (m.op === "inferSp") {
      if (!m.mag) throw new Error("Payload inferSp tidak lengkap.");
      return onInferSp(m, mySeq);
    }
    if (m.op === "inferMdx") {
      if (!m.inp) throw new Error("Payload inferMdx tidak lengkap.");
      return onInferMdx(m, mySeq);
    }
    if (m.op === "warmSp") return onWarmSp(m, mySeq);
    if (m.op === "release") return onRelease();
    throw new Error("Operasi worker tidak dikenal: " + m.op);
  }).catch(fail);
};

async function probeGpu() {
  if (typeof navigator === "undefined" || !navigator.gpu) return { ok: false, note: "WebGPU tidak tersedia di Worker browser ini." };
  try {
    var adapter = await Promise.race([
      navigator.gpu.requestAdapter(),
      new Promise(function (res) { setTimeout(function () { res("timeout"); }, 4000); })
    ]);
    if (adapter === "timeout") return { ok: false, note: "Pengecekan GPU melewati batas waktu." };
    if (!adapter) return { ok: false, note: "Tidak ada GPU yang bisa dipakai browser." };
    return { ok: true, note: "" };
  } catch (e) {
    return { ok: false, note: "Pengecekan GPU gagal: " + ((e && e.message) || e) + "." };
  }
}

async function onInit(m, mySeq) {
  currentStage = "inisialisasi WASM/ONNX Runtime";
  beginOpCancelState(mySeq);
  isMobile = !!m.mobile;
  var note = m.skipSelfTest ? "dsp-ok" : Dsp.selfTest();
  threadsRequested = m.threads | 0;
  var maxThreads = isMobile ? 4 : 8;
  if (threadsRequested < 1) threadsRequested = 1;
  if (threadsRequested > maxThreads) threadsRequested = maxThreads;
  gpuState = { requested: !!m.webgpu, note: "" };
  useGpu = false;
  if (gpuState.requested) {
    currentStage = "memeriksa WebGPU";
    var probe = await probeGpu();
    useGpu = probe.ok;
    gpuState.note = probe.note;
  }
  currentStage = "memuat ONNX Runtime";
  if (useGpu) {
    try { importOrt("ort.webgpu.min.js"); }
    catch (e) {
      useGpu = false;
      gpuState.note = "Bundel WebGPU gagal dimuat (" + ((e && e.message) || e) + ").";
    }
  }
  if (!useGpu) importOrt("ort.wasm.min.js");
  currentStage = "inisialisasi WASM/ONNX Runtime";
  ort.env.wasm.wasmPaths = ORT_BASE;
  var sharedMemoryAvailable = !!(self.crossOriginIsolated && typeof SharedArrayBuffer === "function");
  /* Keep the requested choice visible in the UI; only the runtime falls back when
     the browser cannot use shared WASM memory. Model weights/precision are unchanged. */
  var activeThreads = sharedMemoryAvailable ? threadsRequested : 1;
  ort.env.wasm.numThreads = activeThreads;
  ort.env.wasm.proxy = false;
  ort.env.wasm.simd = true;
  var info = envInfo();
  info.op = "inited";
  info.dsp = note;
  info.sharedMemoryAvailable = sharedMemoryAvailable;
  info.activeThreads = ort.env.wasm.numThreads;
  self.postMessage(info);
}

var mdxScratch = null;
async function dropSessions() {
  var old = sessions;
  sessions = [];
  chunkCache = null;
  mdxScratch = null;
  seqLoadState = null;
  for (var i = 0; i < old.length; i++) {
    try { await old[i].session.release(); } catch (e) {}
  }
}

async function onRelease() {
  await dropSessions();
  kind = null;
  cfg = null;
  self.postMessage({ op: "released" });
}

function buildSessionOpts(gpu, optLevel, nhwc) {
  if (gpu) {
    /* WebGPU (terutama Safari/Metal): graphOptimizationLevel "basic" menghindari sisipan transpose layout CPU (NCHWc).
       Untuk MDX/UVR (TFC-TDF Conv2D), coba preferredLayout "NHWC" (jatuh kembali aman ke standar). Spleeter tetap standar. */
    var gpuEp = nhwc ? { name: "webgpu", preferredLayout: "NHWC" } : "webgpu";
    return {
      executionProviders: [gpuEp],
      graphOptimizationLevel: optLevel || "basic",
      enableCpuMemArena: false,
      enableMemPattern: false
    };
  }
  if (isMobile) {
    /* WASM di mobile/iOS Safari: hindari "all" (pre-packing NCHWc) dan enableMemPattern (pra-alokasi buffer besar)
       yang memicu lonjakan ratusan MB & Safari muat ulang tab pada model besar seperti Kim Vocal 2 (66,7 MB).
       "extended" menggabungkan Conv+BN+aktivasi tanpa duplikasi bobot NCHWc (jatuh kembali aman ke "basic"). */
    return {
      executionProviders: ["wasm"],
      graphOptimizationLevel: optLevel || "extended",
      enableCpuMemArena: false,
      enableMemPattern: false
    };
  }
  return {
    executionProviders: ["wasm"],
    graphOptimizationLevel: optLevel || "all",
    enableCpuMemArena: true,
    enableMemPattern: true
  };
}

async function createSessionWithFallback(bytes, gpu) {
  if (gpu) {
    if (kind === "mdx") {
      try {
        return await ort.InferenceSession.create(bytes, buildSessionOpts(true, "basic", true));
      } catch (eNhwc) {
        return await ort.InferenceSession.create(bytes, buildSessionOpts(true, "basic", false));
      }
    }
    return await ort.InferenceSession.create(bytes, buildSessionOpts(true, "basic", false));
  }
  if (isMobile) {
    try {
      return await ort.InferenceSession.create(bytes, buildSessionOpts(false, "extended", false));
    } catch (eExt) {
      return await ort.InferenceSession.create(bytes, buildSessionOpts(false, "basic", false));
    }
  }
  try {
    return await ort.InferenceSession.create(bytes, buildSessionOpts(false, "all", false));
  } catch (eAll) {
    /* Jika optimasi graf "all" tidak didukung oleh suatu operator/browser, jatuh kembali ke "basic" (presisi tetap sama). */
    return await ort.InferenceSession.create(bytes, buildSessionOpts(false, "basic", false));
  }
}

async function createPartSession(part, idx, state) {
  checkCancel();
  currentStage = "membuat sesi " + (state.gpuStillOk ? "WebGPU" : "WASM") + " untuk " + (part.label || part.role || (idx + 1));
  modelBytes += part.buf.byteLength;
  var bytes = new Uint8Array(part.buf);
  var session = null;
  try {
    if (state.gpuStillOk) {
      try {
        session = await createSessionWithFallback(bytes, true);
        state.backends.push("webgpu");
      } catch (gpuErr) {
        /* Sesi GPU gagal: bagian ini dan sisanya dibuat ulang dengan WASM dari buffer yang sama. */
        state.gpuStillOk = false;
        state.fallbackNote = "Sesi WebGPU gagal (" + ((gpuErr && gpuErr.message) || gpuErr) + "); memakai WASM.";
        checkCancel();
        currentStage = "membuat sesi WASM (cadangan) untuk " + (part.label || part.role || (idx + 1));
      }
    }
    if (!session) {
      session = await createSessionWithFallback(bytes, false);
      state.backends.push("wasm");
    }
    sessions.push({ role: part.role, session: session });
  } finally {
    bytes = null;
    part.buf = null;
  }
}

function finishLoadState(state) {
  var gpuCount = state.backends.filter(function (b) { return b === "webgpu"; }).length;
  currentBackend = gpuCount === 0 ? "wasm" : (gpuCount === state.backends.length ? "webgpu" : "mixed");
  if (state.fallbackNote) gpuState.note = (gpuState.note ? gpuState.note + " " : "") + state.fallbackNote;
  var info = envInfo();
  info.op = "loaded";
  info.backend = currentBackend;
  info.backends = state.backends;
  info.gpuNote = gpuState.note;
  info.loadMs = performance.now() - state.t0;
  info.modelBytes = modelBytes;
  info.inputs = sessions.map(function (s) {
    return { role: s.role, input: s.session.inputNames[0], output: s.session.outputNames[0] };
  });
  self.postMessage(info);
}

/* Muat berurutan (10.24.0): menerima 1 bagian ONNX per pesan agar RAM puncak di iOS Safari/mobile turun ~30%. */
async function onLoadBegin(m, mySeq) {
  chunkCache = null;
  currentStage = "persiapan sesi model ONNX";
  beginOpCancelState(mySeq);
  await dropSessions();
  kind = m.kind;
  cfg = m.cfg || null;
  modelBytes = 0;
  seqLoadState = { gpuStillOk: useGpu, backends: [], fallbackNote: "", t0: performance.now(), count: 0 };
  self.postMessage({ op: "loadBegan" });
}

async function onLoadPart(m, mySeq) {
  beginOpCancelState(mySeq);
  if (!seqLoadState) throw new Error("Sesi muat berurutan belum dimulai");
  try {
    await createPartSession(m.part, seqLoadState.count++, seqLoadState);
    checkCancel();
  } catch (loadErr) {
    await dropSessions();
    if (m && m.part) m.part.buf = null;
    kind = null; cfg = null; modelBytes = 0;
    throw loadErr;
  }
  self.postMessage({ op: "partLoaded", index: seqLoadState.count - 1 });
}

async function onLoadCommit(mySeq) {
  beginOpCancelState(mySeq);
  if (!seqLoadState) throw new Error("Sesi muat berurutan belum dimulai");
  var st = seqLoadState;
  seqLoadState = null;
  finishLoadState(st);
}

async function onLoad(m, mySeq) {
  chunkCache = null;
  currentStage = "persiapan sesi model ONNX";
  beginOpCancelState(mySeq);
  await dropSessions();
  kind = m.kind;
  cfg = m.cfg || null;
  modelBytes = 0;
  var state = { gpuStillOk: useGpu, backends: [], fallbackNote: "", t0: performance.now() };
  try {
    for (var i = 0; i < m.parts.length; i++) {
      await createPartSession(m.parts[i], i, state);
    }
    checkCancel();
  } catch (loadErr) {
    /* Lepaskan sesi parsial dan buffer model yang sudah ditransfer bila pembuatan sesi gagal. */
    await dropSessions();
    if (m && Array.isArray(m.parts)) {
      for (var j = 0; j < m.parts.length; j++) if (m.parts[j]) m.parts[j].buf = null;
    }
    kind = null; cfg = null; modelBytes = 0;
    throw loadErr;
  }
  finishLoadState(state);
}

async function onRunRange(m, mySeq) {
  currentStage = "inferensi Vocal Remover";
  if (!sessions.length) throw new Error("Model belum dimuat di Worker");
  beginOpCancelState(mySeq);
  /* Buffers are transferred from the main thread; reuse them instead of copying. */
  var L = m.l instanceof Float32Array ? m.l : new Float32Array(m.l);
  var R = m.r instanceof Float32Array ? m.r : new Float32Array(m.r);
  var outLen = m.outLen | 0;
  if (!(outLen > 0)) throw new Error("Panjang keluaran tidak sah");
  var peak = modelBytes;
  function note(extra) { if (modelBytes + extra > peak) peak = modelBytes + extra; }
  var out;
  if (kind === "spleeter") out = await runSpleeterRange(L, R, m.bufStart, m.outStart, outLen, note, m);
  else if (kind === "mdx") out = await runMdxRange(L, R, m.bufStart, m.outStart, outLen, note, m);
  else throw new Error("Jenis model tidak dikenal");
  var totalMs = out.stftMs + out.vocalMs + out.guideMs + out.istftMs;
  self.postMessage({
    op: "result",
    totalMs: totalMs,
    stftMs: out.stftMs,
    vocalMs: out.vocalMs,
    guideMs: out.guideMs,
    istftMs: out.istftMs,
    chunks: out.chunks || 0,
    reused: out.reused || 0,
    splits: out.splits || 0,
    frames: out.frames || 0,
    outSamples: out.outSamples,
    peakBytes: peak,
    envThreads: ort.env.wasm.numThreads,
    backend: currentBackend,
    l: out.l,
    r: out.r,
  }, [out.l.buffer, out.r.buffer]);
}

function takeTensorFloat32(t) {
  var d = t.data;
  /* Pada WebGPU, hasil readback t.data berupa Float32Array baru yang berdiri sendiri (bukan view ke heap WASM).
     Jika buffer persis selebar data, langsung transfer tanpa .slice() kedua (hemat salinan RAM 32-64 MB/jendela). */
  if (currentBackend === "webgpu" && d instanceof Float32Array && d.byteOffset === 0 && d.buffer && d.buffer.byteLength === d.byteLength) {
    return d;
  }
  return d.slice();
}

/* Pipeline DSP-GPU (10.20.1 + 10.24.2): hanya inferensi Spleeter (vokal lalu pembanding, urutan dan masukan sama seperti runSpleeterInner).
   STFT dan masker+ISTFT dikerjakan di dsp-worker.js. */
async function onInferSp(m, mySeq) {
  currentStage = "inferensi Spleeter (pipeline)";
  if (!sessions.length || kind !== "spleeter") throw new Error("Model Spleeter belum dimuat di Worker");
  beginOpCancelState(mySeq);
  var mag = m.mag instanceof Float32Array ? m.mag : new Float32Array(m.mag);
  var splits = m.splits | 0;
  if (!(splits > 0) || mag.length !== 2 * splits * 512 * 1024) throw new Error("Bentuk masukan Spleeter tidak sah");
  var vSess = null, guideSess = null;
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].role === "vocals") vSess = sessions[i].session;
    if (sessions[i].role === "guide") guideSess = sessions[i].session;
  }
  if (!vSess || !guideSess) throw new Error("Model Spleeter tidak lengkap (vokal dan model pembanding internal)");
  var shape = [2, splits, 512, 1024];
  var magInput = null, vRes = null, vT = null, gRes = null, gT = null;
  var vOut = null, gOut = null, vocalMs = 0, guideMs = 0, t0;
  try {
    checkCancel();
    self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · inferensi vokal (" + splits + " split)" });
    t0 = performance.now();
    magInput = new ort.Tensor("float32", mag, shape);
    vRes = await vSess.run({ [vSess.inputNames[0]]: magInput });
    vocalMs = performance.now() - t0;
    vT = vRes[vSess.outputNames[0]];
    vOut = takeTensorFloat32(vT);
    if (!vOut || !vOut.buffer || vOut.buffer.byteLength === 0) { vOut = vT.data.slice(); }
    try { vT.dispose(); } catch (e1) {}
    vT = null; vRes = null;
    checkCancel();
    self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · pembanding mask vokal" });
    t0 = performance.now();
    gRes = await guideSess.run({ [guideSess.inputNames[0]]: magInput });
    guideMs = performance.now() - t0;
    gT = gRes[guideSess.outputNames[0]];
    gOut = takeTensorFloat32(gT);
    if (!gOut || !gOut.buffer || gOut.buffer.byteLength === 0) { gOut = gT.data.slice(); }
    try { gT.dispose(); } catch (e2) {}
    gT = null; gRes = null;
  } finally {
    try { if (vT) vT.dispose(); } catch (e3) {}
    try { if (gT) gT.dispose(); } catch (e4) {}
    try { if (magInput) magInput.dispose(); } catch (e5) {}
    magInput = null;
  }
  if (vOut.length !== gOut.length) throw new Error("Bentuk keluaran model vokal dan pembanding tidak sama");
  /* Hitung Wiener mask in-place ke vOut agar transfer antar-worker dan puncak RAM turun 50% (bit-identik). */
  var peakSp = modelBytes + mag.byteLength + vOut.byteLength + gOut.byteLength;
  for (var mi = 0, mlen = vOut.length; mi < mlen; mi++) {
    var vv = vOut[mi], aa = gOut[mi];
    var v2 = vv * vv, a2 = aa * aa;
    var msk = (v2 + 5e-11) / (v2 + a2 + 1e-10);
    vOut[mi] = isFinite(msk) ? msk : 0;
  }
  gOut = null;
  self.postMessage({
    op: "inferred", vocalMs: vocalMs, guideMs: guideMs, splits: splits,
    peakBytes: peakSp,
    backend: currentBackend, mask: vOut
  }, [vOut.buffer]);
}

/* Pipeline DSP-GPU UVR/MDX-Net (10.21.4): inferensi 1 chunk MDX-Net [1, 4, F, T] pada WebGPU.
   mdxStft dan mdxIstft dikerjakan di dsp-worker.js agar tumpang tindih dengan GPU. */
async function onInferMdx(m, mySeq) {
  currentStage = "inferensi UVR (pipeline)";
  if (!sessions.length || kind !== "mdx" || !cfg) throw new Error("Model UVR belum dimuat di Worker");
  beginOpCancelState(mySeq);
  var inp = m.inp instanceof Float32Array ? m.inp : new Float32Array(m.inp);
  var expectLen = 4 * cfg.F * cfg.T;
  if (inp.length !== expectLen) throw new Error("Bentuk masukan UVR tidak sah");
  var session = sessions[0].session;
  var tensor = null, res = null, ot = null, out = null, vocalMs = 0, t0;
  try {
    checkCancel();
    self.postMessage({
      op: "progress",
      msg: "Bagian " + ((m.piece | 0) + 1) + " · chunk " + ((m.chunk | 0) + 1) + "/" + (m.chunks | 0) + " (pipeline UVR)"
    });
    t0 = performance.now();
    tensor = new ort.Tensor("float32", inp, [1, 4, cfg.F, cfg.T]);
    res = await session.run({ [session.inputNames[0]]: tensor });
    vocalMs = performance.now() - t0;
    ot = res[session.outputNames[0]];
    out = takeTensorFloat32(ot);
    if (!out || !out.buffer || out.buffer.byteLength === 0) { out = ot.data.slice(); }
    try { ot.dispose(); } catch (e1) {}
    if (!out.buffer || out.buffer.byteLength === 0) {
      throw new Error("Buffer keluaran WebGPU terlepas sebelum dikirim ke halaman.");
    }
    ot = null; res = null;
  } finally {
    try { if (ot) ot.dispose(); } catch (e1) {}
    try { if (tensor) tensor.dispose(); } catch (e2) {}
    ot = null; tensor = null; res = null;
  }
  self.postMessage({
    op: "inferredMdx", vocalMs: vocalMs,
    peakBytes: modelBytes + inp.byteLength + out.byteLength,
    backend: currentBackend, spec: out
  }, [out.buffer]);
}
/* Pemanasan WebGPU (10.20.1 + 10.24.2): satu inferensi masukan nol pada bentuk jendela penuh
   untuk Spleeter ([2, splits, 512, 1024]) atau MDX/UVR ([1, 4, F, T]), supaya kompilasi shader terjadi
   saat persiapan, bukan di proses pertama. Hasil dibuang; tidak ada keadaan yang berubah. */
async function onWarmSp(m, mySeq) {
  var t0 = performance.now(), note = "";
  beginOpCancelState(mySeq);
  if (currentBackend !== "webgpu" || !sessions.length) {
    self.postMessage({ op: "warmed", ms: 0, skipped: true, note: "" });
    return;
  }
  var shape = null, len = 0;
  if (kind === "spleeter" && sessions.length >= 2) {
    var warmSplits = (m && (m.splits | 0) > 0) ? (m.splits | 0) : 2;
    shape = [2, warmSplits, 512, 1024];
    len = 2 * warmSplits * 512 * 1024;
  } else if (kind === "mdx" && cfg && cfg.F && cfg.T) {
    shape = [1, 4, cfg.F, cfg.T];
    len = 4 * cfg.F * cfg.T;
  } else {
    self.postMessage({ op: "warmed", ms: 0, skipped: true, note: "" });
    return;
  }
  currentStage = "pemanasan sesi WebGPU";
  var input = null;
  try {
    input = new ort.Tensor("float32", new Float32Array(len), shape);
    for (var i = 0; i < sessions.length; i++) {
      checkCancel();
      var sess = sessions[i].session, res = null, outT = null;
      try {
        res = await sess.run({ [sess.inputNames[0]]: input });
        outT = res[sess.outputNames[0]];
        if (outT) { void outT.data; }
      } catch (e) {
        note = "Pemanasan gagal (" + ((e && e.message) || e) + "); sesi tetap dipakai.";
      } finally {
        try { if (outT) outT.dispose(); } catch (e5) {}
        outT = null; res = null;
      }
    }
  } finally {
    try { if (input) input.dispose(); } catch (e6) {}
    input = null;
  }
  self.postMessage({ op: "warmed", ms: performance.now() - t0, skipped: false, note: note });
}

async function runMdxRange(L, R, bufStart, outStart, outLen, note, m) {
  var pack = Dsp.mdxEnvelope(cfg.N, cfg.H, cfg.T);
  var outL = new Float32Array(outLen), outR = new Float32Array(outLen);
  var i0 = Math.floor(outStart / cfg.GEN);
  var i1 = Math.ceil((outStart + outLen) / cfg.GEN) - 1;
  if (i1 < i0) i1 = i0;
  var chunks = i1 - i0 + 1;
  var stftMs = 0, vocalMs = 0, istftMs = 0, done = 0, reused = 0;
  var session = sessions[0].session;
  var runId = m.runId | 0;
  var cacheBytes = chunkCache ? (chunkCache.l.byteLength + chunkCache.r.byteLength) : 0;
  /* Reuse buffer kerja lintas jendela 15 dtk & antar-chunk (hemat ratusan MB alokasi & GC pause di HP/PC). */
  var inpLen = 4 * cfg.F * cfg.T;
  if (!mdxScratch || mdxScratch.ch !== cfg.CH || mdxScratch.inpLen !== inpLen) {
    mdxScratch = {
      ch: cfg.CH,
      inpLen: inpLen,
      xL: new Float32Array(cfg.CH),
      xR: new Float32Array(cfg.CH),
      inp: new Float32Array(inpLen)
    };
  }
  var xL = mdxScratch.xL;
  var xR = mdxScratch.xR;
  var inp = mdxScratch.inp;
  var lastChunkVocalMs = 0;
  for (var i = i0; i <= i1; i++) {
    checkCancel();
    var segL, segR;
    if (runId && chunkCache && chunkCache.runId === runId && chunkCache.idx === i) {
      /* Chunk ini sudah dihitung di jendela sebelumnya dari masukan yang sama; hasilnya identik. */
      segL = chunkCache.l; segR = chunkCache.r;
      reused++; done++;
      self.postMessage({
        op: "progress",
        msg: "Bagian " + ((m.piece | 0) + 1) + ", jendela " + ((m.sub | 0) + 1) + "/" + m.subCount + ", chunk " + done + "/" + chunks + " (dipakai ulang)"
      });
    } else {
      var local = i * cfg.GEN - cfg.TR - bufStart;
      if (Dsp.pcmWindowInto) {
        Dsp.pcmWindowInto(L, local, cfg.CH, xL);
        Dsp.pcmWindowInto(R, local, cfg.CH, xR);
      } else {
        xL = Dsp.pcmWindow(L, local, cfg.CH);
        xR = Dsp.pcmWindow(R, local, cfg.CH);
      }
      note(inp.byteLength + xL.byteLength + xR.byteLength + outL.byteLength * 4 + cacheBytes);
      var t0 = performance.now();
      if (Dsp.mdxStftStereo) {
        Dsp.mdxStftStereo(xL, xR, cfg, pack.win, inp);
      } else {
        Dsp.mdxStft(xL, cfg, pack.win, inp, 0);
        Dsp.mdxStft(xR, cfg, pack.win, inp, 1);
      }
      stftMs += performance.now() - t0;
      done++;
      self.postMessage({
        op: "progress",
        msg: "Bagian " + ((m.piece | 0) + 1) + ", jendela " + ((m.sub | 0) + 1) + "/" + m.subCount + ", chunk " + done + "/" + chunks
      });
      t0 = performance.now();
      var tensor = new ort.Tensor("float32", inp, [1, 4, cfg.F, cfg.T]);
      var res = null, ot = null;
      try {
        res = await session.run({ [session.inputNames[0]]: tensor });
        lastChunkVocalMs = performance.now() - t0; vocalMs += lastChunkVocalMs;
        ot = res[session.outputNames[0]];
        var spec = ot.data;
        t0 = performance.now();
        if (Dsp.mdxIstftStereo) {
          var ms = Dsp.mdxIstftStereo(spec, cfg, pack.win, pack.env);
          segL = ms.l; segR = ms.r;
        } else {
          segL = Dsp.mdxIstft(spec, 0, cfg, pack.win, pack.env);
          segR = Dsp.mdxIstft(spec, 1, cfg, pack.win, pack.env);
        }
        istftMs += performance.now() - t0;
      } finally {
        /* Selalu lepaskan tensor keluaran (juga saat error) agar buffer ORT tidak menumpuk. */
        try { if (ot) ot.dispose(); } catch (e) {}
        try { tensor.dispose(); } catch (e) {}
        res = null; ot = null;
      }
      if (currentBackend === "webgpu" && i < i1) {
        /* Pacing adaptif WebGPU: cepat (4 md) saat GPU HP dingin, naik saat beban/panas meningkat (iOS Metal & Android Vulkan),
           serta jeda singkat 8 md pada iGPU desktop lambat (>1,5 dtk/chunk) agar driver GPU tidak TDR. */
        var paceMs = isMobile
          ? (lastChunkVocalMs >= 1400 ? 32 : (lastChunkVocalMs >= 800 ? 20 : (lastChunkVocalMs >= 350 ? 10 : 4)))
          : (lastChunkVocalMs >= 1500 ? 8 : 0);
        if (paceMs > 0) await new Promise(function (resolve) { setTimeout(resolve, paceMs); });
      }
    }
    var segAbs = i * cfg.GEN;
    var abs0 = Math.max(segAbs, outStart);
    var abs1 = Math.min(segAbs + segL.length, outStart + outLen);
    if (abs1 > abs0) {
      var from = abs0 - segAbs;
      var to = abs0 - outStart;
      var n = abs1 - abs0;
      outL.set(segL.subarray(from, from + n), to);
      outR.set(segR.subarray(from, from + n), to);
    }
    /* Simpan chunk terakhir jendela ini; jendela berikutnya sering dimulai dari chunk yang sama. */
    if (runId && i === i1) chunkCache = { runId: runId, idx: i, l: segL, r: segR };
  }
  return {
    l: outL, r: outR, stftMs: stftMs, vocalMs: vocalMs, guideMs: 0, istftMs: istftMs,
    chunks: chunks - reused, reused: reused, splits: 0, outSamples: outLen
  };
}

async function runSpleeterRange(L, R, bufStart, outStart, outLen, note, m) {
  var full = await runSpleeter(L, R, note, m);
  var outL = new Float32Array(outLen), outR = new Float32Array(outLen);
  var src0 = outStart - bufStart;
  var n = Math.min(outLen, full.l.length - src0, full.r.length - src0);
  if (src0 < 0 || n <= 0) throw new Error("Jendela Spleeter tidak menutup bagian ini (awal " + src0 + ").");
  outL.set(full.l.subarray(src0, src0 + n));
  outR.set(full.r.subarray(src0, src0 + n));
  full.l = null;
  full.r = null;
  return {
    l: outL, r: outR, stftMs: full.stftMs, vocalMs: full.vocalMs, guideMs: full.guideMs, istftMs: full.istftMs,
    chunks: 0, splits: full.splits, frames: full.frames, outSamples: n
  };
}

async function runSpleeter(L, R, note, m) {
  var vTensor = null, guideTensor = null, magInput = null;
  try {
    return await runSpleeterInner(L, R, note, m, function (a, b, c) {
      if (a !== undefined) vTensor = a;
      if (b !== undefined) guideTensor = b;
      if (c !== undefined) magInput = c;
    });
  } finally {
    try { if (vTensor) vTensor.dispose(); } catch (e) {}
    try { if (guideTensor) guideTensor.dispose(); } catch (e) {}
    try { if (magInput) magInput.dispose(); } catch (e) {}
  }
}

async function runSpleeterInner(L, R, note, m, hold) {
  checkCancel();
  self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · STFT" });
  var an = SpStages.analyze(L, R);
  var left = an.left, right = an.right, frames = an.frames, splits = an.splits, mag = an.mag, stftMs = an.stftMs;
  note(mag.byteLength + left.real.byteLength * 4);
  var vSess = null, guideSess = null;
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].role === "vocals") vSess = sessions[i].session;
    if (sessions[i].role === "guide") guideSess = sessions[i].session;
  }
  if (!vSess || !guideSess) throw new Error("Model Spleeter tidak lengkap (vokal dan model pembanding internal)");
  var shape = [2, splits, 512, 1024];
  checkCancel();
  self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · inferensi vokal (" + splits + " split)" });
  var t0 = performance.now();
  var magInput = new ort.Tensor("float32", mag, shape);
  hold(undefined, undefined, magInput);
  var vRes = await vSess.run({ [vSess.inputNames[0]]: magInput });
  var vocalMs = performance.now() - t0;
  var vTensor = vRes[vSess.outputNames[0]];
  hold(vTensor, undefined, undefined);
  /* Keep the ORT-owned output buffer; copying it doubles peak mobile RAM. */
  var vData = vTensor.data;
  vRes = null;
  checkCancel();
  self.postMessage({ op: "progress", msg: "Bagian " + ((m.piece | 0) + 1) + " · pembanding mask vokal" });
  t0 = performance.now();
  var guideRes = await guideSess.run({ [guideSess.inputNames[0]]: magInput });
  var guideMs = performance.now() - t0;
  /* Lepaskan tensor masukan dan buffer mag segera setelah kedua inferensi selesai. */
  try { magInput.dispose(); } catch (e0) {}
  hold(undefined, undefined, null);
  magInput = null;
  mag = null;
  var guideTensor = guideRes[guideSess.outputNames[0]];
  hold(undefined, guideTensor, undefined);
  var guideData = guideTensor.data;
  guideRes = null;
  t0 = performance.now();
  SpStages.applyMask(left, right, frames, splits, vData, guideData);
  try { vTensor.dispose(); } catch (e3) {}
  try { guideTensor.dispose(); } catch (e4) {}
  hold(null, null, undefined);
  vData = null;
  guideData = null;
  vTensor = null;
  guideTensor = null;
  var out = SpStages.istftTrim(left, right, frames, L.length);
  var istftMs = performance.now() - t0;
  return { l: out.l, r: out.r, stftMs: stftMs, vocalMs: vocalMs, guideMs: guideMs, istftMs: istftMs, splits: splits, frames: frames, outSamples: out.outSamples };
}
