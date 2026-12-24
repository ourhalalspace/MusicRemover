(function () {
"use strict";
var SR = 44100;
var $ = function (id) { return document.getElementById(id); };
var IS_MOBILE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "")
  || (/MacIntel/.test(navigator.platform || "") && (navigator.maxTouchPoints || 0) > 1);
var DEV_MEM_GB = Number(navigator.deviceMemory || 0);
var IS_LOW_RAM_MOBILE = IS_MOBILE && (!DEV_MEM_GB || DEV_MEM_GB <= 4);
var PIECE = (IS_MOBILE ? 60 : 120) * SR;
/* Jendela inferensi internal tetap 15 detik untuk mengendalikan puncak memori.
   Pilihan di UI mengatur ukuran hasil vokal yang disimpan, bukan mengubah model. */
var SUB = 15 * SR;
/* Spleeter (10.19.4): model selalu menghitung kelipatan 512 frame. Jendela 15 dtk menghasilkan sekitar 650 frame,
   dibulatkan ke 1024, jadi sekitar 36% komputasi hanya nol. Jendela 1019 x 1024 sampel (sekitar 23,66 dtk), dengan konteks
   N = 4096 di kedua sisi, menghasilkan tepat 1024 frame (2 split penuh). Bentuk tensor ONNX sama dengan sebelumnya.
   Kelipatan hop (1024), jadi bufStart tiap jendela jatuh tepat di batas hop. MDX tetap 15 dtk (GEN tidak selaras). */
var SUB_SPL = 1019 * 1024;
function subFor(model) { return model && model.kind === "spleeter" ? SUB_SPL : SUB; }
function subText(model) {
  var sec = subFor(model) / SR;
  return sec === 15 ? "15 detik" : (Math.round(sec * 100) / 100).toString().replace(".", ",") + " detik";
}
var PROCESS_SETTINGS_KEY = "musicremover-v1-process-settings";
var lastProcessingSummary = null;
function readPiece() {
  var v = $("pcsel").value, min;
  if (v === "0") return Number.MAX_SAFE_INTEGER;
  if (v === "custom") min = parseFloat(String($("pccustom").value).replace(",", "."));
  else min = +v;
  if (!isFinite(min) || min <= 0) min = 2;
  if (min > 15) { min = 15; $("pccustom").value = "15"; }
  if (min < 0.5) { min = 0.5; $("pccustom").value = "0.5"; }
  var sub = subFor(currentModel());
  return Math.max(1, Math.round(min * 60 / (sub / SR))) * sub;
}
function saveProcessSettings() {
  try {
    var curM = (typeof currentModel === "function" && currentModel()) ? currentModel().id : "sp32";
    localStorage.setItem(PROCESS_SETTINGS_KEY, JSON.stringify({
      model: curM,
      piece: $("pcsel").value, custom: $("pccustom").value, threads: threadEl.value,
      webgpu: gpuEl.checked ? "1" : "0",
      spPipe: spPipePref ? "1" : "0",
      uvrPipe: uvrPipePref ? "1" : "0",
      uvrDepth: uvrDepthEl ? uvrDepthEl.value : "2",
      spDepth: spDepthEl.value
    }));
  } catch (e) {}
}
var hasSavedWebgpuPref = false;
function restoreProcessSettings() {
  var saved = null;
  try { saved = JSON.parse(localStorage.getItem(PROCESS_SETTINGS_KEY) || "null"); } catch (e) {}
  var defaultSpDepth = IS_LOW_RAM_MOBILE ? "2" : "3";
  var defaultUvrDepth = (!IS_MOBILE && (!DEV_MEM_GB || DEV_MEM_GB >= 8)) ? "3" : "2";
  if (saved) {
    if (saved.model != null && typeof modelEl !== "undefined" && modelEl) {
      for (var mi = 0; mi < MODELS.length; mi++) {
        if (MODELS[mi].id === String(saved.model)) { modelEl.selectedIndex = mi; break; }
      }
    }
    if (saved.piece != null && Array.prototype.some.call($("pcsel").options, function (o) { return o.value === String(saved.piece); })) $("pcsel").value = String(saved.piece);
    if (saved.custom != null) $("pccustom").value = saved.custom;
    if (saved.threads != null && Array.prototype.some.call(threadEl.options, function (o) { return o.value === String(saved.threads); })) threadEl.value = String(saved.threads);
    if (saved.webgpu != null) {
      hasSavedWebgpuPref = true;
      gpuEl.checked = String(saved.webgpu) === "1";
    }
    spPipePref = String(saved.spPipe) !== "0";
    uvrPipePref = saved.uvrPipe != null ? String(saved.uvrPipe) !== "0" : !IS_MOBILE;
    spPipeEl.checked = spPipePref;
    if (uvrPipeEl) uvrPipeEl.checked = uvrPipePref;
    if (uvrDepthEl) {
      uvrDepthEl.value = ["2", "3"].indexOf(String(saved.uvrDepth)) >= 0 ? String(saved.uvrDepth) : defaultUvrDepth;
    }
    spDepthEl.value = ["2", "3"].indexOf(String(saved.spDepth)) >= 0 ? String(saved.spDepth) : defaultSpDepth;
  } else if (IS_MOBILE) {
    $("pcsel").value = "1";
    uvrPipePref = false;
    if (uvrPipeEl) uvrPipeEl.checked = false;
    if (uvrDepthEl) uvrDepthEl.value = defaultUvrDepth;
    spDepthEl.value = defaultSpDepth;
  } else {
    uvrPipePref = true;
    if (uvrPipeEl) uvrPipeEl.checked = true;
    if (uvrDepthEl) uvrDepthEl.value = defaultUvrDepth;
    spDepthEl.value = defaultSpDepth;
  }
}
function applyPiece() {
  $("pccustomWrap").hidden = $("pcsel").value !== "custom";
  PIECE = readPiece();
  var noSplit = $("pcsel").value === "0";
  var mins = noSplit ? 0 : PIECE / SR / 60;
  $("pcnote").textContent = noSplit
    ? "Tanpa pecah: seluruh audio digabung menjadi satu hasil utuh (disimpan sementara di penyimpanan lokal sebelum diekspor). Agar RAM tetap hemat dan kualitas tidak berubah, pemrosesan model tetap berjalan per jendela internal " + subText(currentModel()) + ". Untuk file sangat panjang/besar, mode pecah lebih aman bagi memori dan ruang penyimpanan."
    : "Panjang hasil per bagian " + clock(PIECE / SR) + ". Perkiraan ruang sementara sekitar " + Math.round(mins * 10.6)
      + " MB per bagian (disimpan di OPFS/IndexedDB agar RAM tetap ringan). Jendela pemrosesan internal tetap " + subText(currentModel()) + " dengan kualitas audio yang sama.";
  if (typeof source !== "undefined" && source) {
    source.pieces = Math.ceil(source.samples / PIECE);
    source.note = source.note.replace(/\d+ (?:pecahan|bagian)/, source.pieces + (source.pieces === 1 ? " bagian" : " bagian"));
    var last = source.samples - (source.pieces - 1) * PIECE;
    $("info").textContent = source.note + (noSplit ? " Seluruh hasil disimpan sebagai satu bagian." : " Bagian terakhir " + clock(last / SR) + ".")
      + (source.resampled ? " Audio diubah ke 44.100 Hz." : "");
  }
  updateResumeUi();
}
var MAX_FULL = (IS_MOBILE ? 24 : 40) * 1024 * 1024;
var MAX_HOLD = (IS_MOBILE ? 6 : 8) * 60 * SR;

var mdxCfg = window.MRModels.mdxCfg;
var MODELS = window.MRModels.MODELS;
var MODEL_CACHE_NAME = window.MRModels.MODEL_CACHE_NAME;
var isModelBundled = window.MRModels.isModelBundled;

var modelEl = $("model"), threadEl = $("threads");
var spPipeEl = $("spPipe");
var uvrPipeEl = $("uvrPipe");
var uvrDepthEl = $("uvrDepth");
var spDepthEl = $("spDepth");
var spPipePref = true, uvrPipePref = true, uvrLastChunk = null;
var gpuEl = $("webgpu"), gpuSupport = { state: "checking", reason: "", limits: null };
var worker = null, pending = null, loadedKey = "", prepInfo = null;
var modelPrepBusy = false, lastModelLoadErr = { modelId: "", text: "" }, modelCachedMap = {}, paintPerModelCacheList = null;
var dspPool = null;
var source = null, pieces = [], busy = false, stopFlag = false, audioUrl = "";
var batchQueue = [], batchBusy = false, batchStop = false, batchPaused = false, batchPauseResolver = null, batchEta = null;
var modelUsed = "", modelFetchController = null, fallbackDbPromise = null;
var linkPreviewObjectUrl = "";
var linkPreviewCompatUrl = "", linkPreviewAudioUrl = "";
var compatPreviewFile = null, compatPreviewDuration = 0;
var videoPreviewToken = 0, videoLoadToken = 0, videoPreviewCompatUrl = "", videoPreviewAudioUrl = "";
var remoteLowerPreviewToken = 0, remoteVocalPreviewUrl = "", vcmpMode = "res";
var runIdCounter = 0;
var hardCancelTimer = 0, hardCancelTarget = null, resumeInfo = null, activeSink = null, runLog = [], pieceDiag = [], lastPeakEst = 0, lastGpuFailed = false, runWasBackgrounded = false;
function cancelWatchdogMs(model, backend, pendingOp) {
  if (pendingOp === "inited" || pendingOp === "loaded" || pendingOp === "warmed") return 6000;
  var base = 10000;
  var id = model && model.id ? model.id : "";
  if (id === "sp32" || id === "sp16") base = backend === "webgpu" ? 8000 : 14000;
  else base = backend === "webgpu" ? 6000 : 10000;
  if (IS_MOBILE && backend !== "webgpu" && base < 15000) base += 4000;
  return base;
}
var MEMORY_FALLBACK_LIMIT = (IS_MOBILE ? 48 : 128) * 1024 * 1024;

function num(n, d) { return Number(n).toFixed(d).replace(".", ","); }
function mb(n) { return num(n / 1048576, 1) + " MB"; }
function clock(sec) {
  sec = Math.max(0, Math.round(sec));
  var m = Math.floor(sec / 60), s = sec % 60;
  return m + ":" + (s < 10 ? "0" : "") + s;
}
function elapsedLabel(ms) {
  var sec = Math.max(0, ms / 1000);
  if (sec < 60) return (sec < 10 ? sec.toFixed(1).replace(".", ",") : Math.round(sec)) + " detik";
  var whole = Math.round(sec), h = Math.floor(whole / 3600), m = Math.floor((whole % 3600) / 60), r = whole % 60;
  return (h ? h + " jam " : "") + (m ? m + " menit " : "") + r + " detik";
}
var uiSyncQueued = false;
function scheduleUiSync() {
  if (uiSyncQueued) return;
  uiSyncQueued = true;
  var run = function () {
    uiSyncQueued = false;
    if (typeof paintSourceCard === "function") paintSourceCard();
    if (typeof paintModelCard === "function") paintModelCard();
    if (typeof paintPerModelCacheList === "function") paintPerModelCacheList();
    if (typeof syncProcessButtons === "function") syncProcessButtons();
    if (typeof updateFlowUi === "function") updateFlowUi();
    if (typeof phaseDTick === "function") phaseDTick();
    if (typeof syncAuxUi === "function") syncAuxUi();
  };
  if (typeof requestAnimationFrame === "function" && !document.hidden) requestAnimationFrame(run);
  else setTimeout(run, 0);
}
function setStatus(t) {
  if (modelPrepBusy && $("modelStageText")) {
    $("modelStageText").textContent = t;
  } else {
    $("st").textContent = t;
  }
  scheduleUiSync();
}
var _barRaf = 0, _barPending = undefined;
function _applyBar(p) {
  var pctVal = p == null ? null : Math.round(Math.max(0, Math.min(1, p)) * 100);
  $("bar").style.width = (p == null ? "0" : Math.max(0, Math.min(1, p)) * 100) + "%";
  var pctEl = $("audioStagePct");
  if (pctEl) pctEl.textContent = pctVal == null ? "" : (pctVal + "%");
  var wrap = $("barWrap");
  if (wrap) {
    if (p == null) { wrap.removeAttribute("aria-valuenow"); wrap.removeAttribute("aria-valuetext"); }
    else {
      wrap.setAttribute("aria-valuenow", String(pctVal));
      wrap.setAttribute("aria-valuetext", pctVal + " persen");
    }
  }
  scheduleUiSync();
}
function setBar(p) {
  _barPending = p;
  if (p == null || p <= 0 || p >= 1 || typeof requestAnimationFrame !== "function" || document.hidden) {
    if (_barRaf) { cancelAnimationFrame(_barRaf); _barRaf = 0; }
    _applyBar(p);
    return;
  }
  if (_barRaf) return;
  _barRaf = requestAnimationFrame(function () {
    _barRaf = 0;
    _applyBar(_barPending);
  });
}
var sessionErrLog = [];
function paintDiagErrors() {
  var list = $("diagErrList"), empty = $("diagErrEmpty"), clr = $("diagErrClear");
  if (!list || !empty) return;
  list.replaceChildren();
  if (!sessionErrLog.length) {
    empty.hidden = false;
    list.hidden = true;
    if (clr) clr.hidden = true;
    return;
  }
  empty.hidden = true;
  list.hidden = false;
  if (clr) clr.hidden = false;
  sessionErrLog.slice().reverse().forEach(function (entry) {
    var li = document.createElement("li");
    li.className = "diag-err-item";
    var tm = document.createElement("span");
    tm.className = "diag-err-time";
    tm.textContent = entry.time;
    var msg = document.createElement("span");
    msg.textContent = entry.text;
    li.appendChild(tm);
    li.appendChild(msg);
    list.appendChild(li);
  });
}
function recordSessionErr(msg) {
  var text = String(msg || "").trim();
  if (!text) return;
  var now = new Date();
  var stamp = pad2(now.getHours()) + ":" + pad2(now.getMinutes()) + ":" + pad2(now.getSeconds());
  sessionErrLog.push({ time: stamp, text: text });
  if (sessionErrLog.length > 20) sessionErrLog = sessionErrLog.slice(sessionErrLog.length - 20);
  paintDiagErrors();
}
function setErr(e) {
  var msg = e ? (e.message || String(e)) : "";
  $("err").textContent = e ? ("Gagal: " + msg) : "";
  var hint = $("errHint");
  var fh = e ? window.VPConvenience.friendlyHint(msg) : null;
  if (hint) { hint.textContent = fh ? "Saran: " + fh.text : ""; }
  var recRow = $("errRecoveryRow");
  if (recRow) {
    var isOom = !!(e && ((fh && fh.kind === "oom") || /out of memory|allocation failed|memory|memori/i.test(msg)));
    recRow.hidden = !isOom;
  }
  if (e && msg) recordSessionErr(msg);
  scheduleUiSync();
}
(function () {
  var lowBtn = $("errLowRamBtn");
  if (!lowBtn) return;
  lowBtn.addEventListener("click", function () {
    if (typeof busy !== "undefined" && busy) return;
    if (modelEl) {
      for (var i = 0; i < MODELS.length; i++) {
        if (MODELS[i].id === "sp16") { modelEl.selectedIndex = i; break; }
      }
      modelEl.dispatchEvent(new Event("change"));
    }
    var th = $("threads"), seg = $("pcsel");
    if (th) { th.value = "1"; th.dispatchEvent(new Event("change")); }
    if (seg) { seg.value = "1"; seg.dispatchEvent(new Event("change")); }
    setErr(null);
    setWarn("Mode Hemat HP aktif (Spleeter fp16 · 1 thread · segmen 1 menit). Tekan Mulai Pisahkan Vokal untuk mencoba lagi.");
  });
})();
function parseFlexibleTimeSec(raw) {
  var s = String(raw == null ? "" : raw).trim().replace(/,/g, ".");
  if (!s) return 0;
  if (s.indexOf(":") >= 0) {
    var parts = s.split(":");
    if (parts.length === 2) {
      var m = parseFloat(parts[0]) || 0;
      var sec = parseFloat(parts[1]) || 0;
      return Math.max(0, m * 60 + sec);
    }
    if (parts.length === 3) {
      var h = parseFloat(parts[0]) || 0;
      var m3 = parseFloat(parts[1]) || 0;
      var s3 = parseFloat(parts[2]) || 0;
      return Math.max(0, h * 3600 + m3 * 60 + s3);
    }
  }
  var n = parseFloat(s);
  return (isFinite(n) && n > 0) ? n : 0;
}
function getPreTrimRange() {
  var totalSamples = source ? source.samples : 0;
  if (!totalSamples) return { start: 0, end: 0, total: 0, active: false };
  var sEl = $("preTrimStart"), eEl = $("preTrimEnd");
  var sSec = sEl && sEl.value !== "" ? parseFlexibleTimeSec(sEl.value) : 0;
  var eSec = eEl && eEl.value !== "" ? parseFlexibleTimeSec(eEl.value) : 0;
  var start = Math.min(totalSamples, Math.round(sSec * SR));
  var end = eSec > sSec ? Math.min(totalSamples, Math.round(eSec * SR)) : totalSamples;
  if (end <= start) { start = 0; end = totalSamples; }
  return { start: start, end: end, total: Math.max(1, end - start), active: start > 0 || end < totalSamples };
}
function updatePreTrimNote() {
  var note = $("preTrimNote");
  if (!note) return;
  if (!source) { note.textContent = "Memproses seluruh durasi berkas."; return; }
  var fmtTrimSec = function (sec) {
    var s = Math.max(0, Math.round(sec || 0));
    return pad2(Math.floor(s / 60)) + ":" + pad2(s % 60);
  };
  var r = getPreTrimRange();
  var totalSec = source.samples / SR;
  if (!r.active) {
    note.textContent = "Memproses seluruh durasi berkas (" + fmtTrimSec(totalSec) + ").";
  } else {
    note.textContent = "Rentang proses aktif: " + fmtTrimSec(r.start / SR) + " – " + fmtTrimSec(r.end / SR) + " (" + fmtTrimSec(r.total / SR) + ").";
  }
}
function syncQuickModePills() {
  var bar = $("quickModeBar");
  if (!bar || !modelEl) return;
  var curId = currentModel() ? currentModel().id : "";
  var pills = bar.querySelectorAll("[data-quick-mode]");
  for (var i = 0; i < pills.length; i++) {
    var active = pills[i].getAttribute("data-quick-mode") === curId;
    pills[i].classList.toggle("is-active", active);
    pills[i].setAttribute("aria-pressed", active ? "true" : "false");
  }
}
(function () {
  var bar = $("quickModeBar");
  if (bar) {
    bar.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest("[data-quick-mode]") : null;
      if (!btn || (typeof busy !== "undefined" && busy)) return;
      var targetId = btn.getAttribute("data-quick-mode");
      if (!targetId || !modelEl) return;
      for (var i = 0; i < MODELS.length; i++) {
        if (MODELS[i].id === targetId) { modelEl.selectedIndex = i; break; }
      }
      modelEl.dispatchEvent(new Event("change"));
      syncQuickModePills();
    });
  }
  if (modelEl) modelEl.addEventListener("change", syncQuickModePills);
  var sEl = $("preTrimStart"), eEl = $("preTrimEnd"), rBtn = $("preTrimReset");
  if (sEl) sEl.addEventListener("input", updatePreTrimNote);
  if (eEl) eEl.addEventListener("input", updatePreTrimNote);
  if (rBtn) rBtn.addEventListener("click", function () {
    if (sEl) sEl.value = "";
    if (eEl) eEl.value = "";
    updatePreTrimNote();
  });
  syncQuickModePills();
})();
(function () {
  var deferredInstall = null;
  var installBtn = $("installAppBtn");
  var shareBtn = $("shareAppBtn");
  var pubMsg = $("pubActionMsg");
  function setPubMsg(txt) { if (pubMsg) pubMsg.textContent = txt || ""; }

  window.addEventListener("beforeinstallprompt", function (ev) {
    ev.preventDefault();
    deferredInstall = ev;
  });

  if (installBtn) {
    installBtn.addEventListener("click", async function () {
      var isStandalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || !!window.navigator.standalone;
      if (isStandalone) {
        setPubMsg("Aplikasi sudah terpasang di perangkat ini.");
        return;
      }
      if (deferredInstall && typeof deferredInstall.prompt === "function") {
        try {
          deferredInstall.prompt();
          var choice = await deferredInstall.userChoice;
          deferredInstall = null;
          setPubMsg(choice && choice.outcome === "accepted"
            ? "Music Remover sedang dipasang ke perangkat Anda."
            : "Pemasangan dibatalkan. Anda bisa memasangnya lagi kapan saja.");
          return;
        } catch (e) {}
      }
      var ua = navigator.userAgent || "";
      if (/iPhone|iPad|iPod/i.test(ua)) {
        setPubMsg("Di Safari iPhone/iPad: ketuk ikon Bagikan (Share) di bawah, lalu pilih Tambah ke Layar Utama.");
      } else {
        setPubMsg("Buka menu browser (⋮) lalu pilih Tambahkan ke Layar Utama / Instal Aplikasi.");
      }
    });
  }

  if (shareBtn) {
    shareBtn.addEventListener("click", async function () {
      var shareData = {
        title: "Music Remover — Vocal Studio",
        text: "Hapus musik latar & isolasi vokal langsung di browser (100% gratis, tanpa upload ke server).",
        url: "https://ourhalalspace.github.io/MusicRemover/"
      };
      if (navigator.share) {
        try {
          await navigator.share(shareData);
          setPubMsg("Terima kasih sudah membagikan Music Remover!");
          return;
        } catch (e) {
          if (e && e.name === "AbortError") return;
        }
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(shareData.url);
          setPubMsg("Tautan disalin ke clipboard!");
          return;
        }
      } catch (e2) {}
      setPubMsg("Salin tautan ini: " + shareData.url);
    });
  }
})();
function setWarn(t) { $("warn").textContent = t || ""; }
function appendWarn(t) {
  if (!t) return;
  var old = $("warn").textContent || "";
  if (old.indexOf(t) < 0) setWarn(old ? old + " " + t : t);
}
function currentModel() { return MODELS[modelEl.selectedIndex]; }
function pad2(n) { return (n < 10 ? "0" : "") + n; }
function cleanClipText(text, max) {
  var s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s || s.length <= max) return s;
  var cut = s.slice(0, Math.max(1, max - 1));
  var sp = cut.lastIndexOf(" ");
  if (sp > Math.floor(max * 0.55)) cut = cut.slice(0, sp);
  return cut.replace(/[,;:\-–—(\s]+$/, "") + "…";
}
function friendlyModelError(err, model) {
  var raw = String((err && err.message) || err || "Model gagal disiapkan.").trim();
  if (/AbortError|dibatalkan/i.test(raw)) return "Pemuatan model dibatalkan.";
  if (/Failed to fetch|NetworkError|Load failed|HTTP 5\d\d|HTTP 4\d\d|Unduh gagal/i.test(raw)) {
    return "Gagal mengunduh berkas model " + (model ? model.label : "") + ". Periksa koneksi internet Anda lalu coba lagi.";
  }
  if (/out of memory|allocation failed|memory|RangeError/i.test(raw)) {
    return "Memori browser tidak cukup untuk memuat " + (model ? model.label : "model ini") + ". Tutup tab lain atau pilih Spleeter / UVR fp16.";
  }
  if (/SHA-256|ukuran.*tidak lengkap|ditolak/i.test(raw)) {
    return "Unduhan model tidak utuh atau korup. Coba tekan Mulai lagi agar diunduh ulang.";
  }
  return cleanClipText(raw, 200);
}
async function refreshModelCacheMap() {
  if (!self.caches) return;
  try {
    var names = [MODEL_CACHE_NAME];
    var boxes = [];
    for (var i = 0; i < names.length; i++) {
      if (await caches.has(names[i])) boxes.push(await caches.open(names[i]));
    }
    var next = {};
    for (var mi = 0; mi < MODELS.length; mi++) {
      var m = MODELS[mi], allHit = boxes.length > 0;
      for (var pi = 0; pi < m.parts.length && allHit; pi++) {
        var found = false;
        for (var bi = 0; bi < boxes.length && !found; bi++) {
          if (await boxes[bi].match(m.parts[pi].url)) found = true;
        }
        if (!found) allHit = false;
      }
      next[m.id] = allHit;
    }
    modelCachedMap = next;
    if (typeof paintModelCard === "function") paintModelCard();
    if (typeof paintPerModelCacheList === "function") paintPerModelCacheList();
  } catch (e) {}
}
function setPill(el, text, tone) {
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
  if (tone) { if (el.getAttribute("data-tone") !== tone) el.setAttribute("data-tone", tone); }
  else if (el.hasAttribute("data-tone")) el.removeAttribute("data-tone");
}
function paintSourceCard() {
  var badge = $("sourceStateBadge");
  var drop = $("localDropBox"), fileCard = $("selectedFileCard");
  var kindEl = $("selectedFileKind"), nameEl = $("selectedFileName");
  var btnLbl = $("fileBtnLabel"), dropHint = $("dropHintText");
  if (batchQueue && batchQueue.length && typeof activeSrcTab !== "undefined" && activeSrcTab === "batch") {
    setPill(badge, batchQueue.length + " berkas antrean", batchBusy ? "busy" : "ready");
  } else if (source) {
    setPill(badge, "Siap diproses", "ready");
  } else {
    setPill(badge, "Belum dipilih", "");
  }
  var hasLocal = !!source;
  if (drop) drop.classList.toggle("has-file", hasLocal);
  if (btnLbl) btnLbl.textContent = hasLocal ? "Ganti file audio / video" : "Pilih file audio / video";
  if (dropHint) dropHint.hidden = hasLocal;
  if (fileCard) {
    if (source) {
      fileCard.hidden = false;
      var isVid = !!(videoFile || (source.file && isVideoFile(source.file)));
      if (kindEl) kindEl.textContent = isVid ? "Video" : "Audio";
      if (nameEl) nameEl.textContent = source.name || "Berkas terpilih";
    } else {
      fileCard.hidden = true;
    }
  }
}
function paintModelCard() {
  var m = currentModel();
  if (!m) return;
  var nameEl = $("modelCardName"), badge = $("modelReadyBadge"), desc = $("modelShortDesc"), chips = $("modelMetaChips"), errBox = $("modelLoadErrNote");
  var stBadge = $("modelStageBadge"), stText = $("modelStageText");
  if (nameEl) nameEl.textContent = m.label;
  if (desc) desc.textContent = m.shortDesc || m.note;
  if (chips) {
    var chipKey = m.id + "|" + m.bytesLabel;
    if (chips.getAttribute("data-key") !== chipKey) {
      chips.setAttribute("data-key", chipKey);
      chips.replaceChildren();
      [
        ["Sumber", isModelBundled(m) ? "Bundel aplikasi" : "Unduh HuggingFace"],
        ["Kualitas", m.qualityLabel || "Standar"],
        ["Presisi", m.precisionLabel || "FP32"],
        ["Ukuran", m.bytesLabel],
        ["Memori", m.memLabel || "Sedang"]
      ].forEach(function (pair) {
        var c = document.createElement("span");
        c.className = "meta-chip";
        var k = document.createElement("span");
        k.textContent = pair[0] + ":";
        c.appendChild(k);
        c.appendChild(document.createTextNode(" " + pair[1]));
        chips.appendChild(c);
      });
    }
  }
  var isLoaded = !!(worker && prepInfo && loadedKey && loadedKey.split("|")[0] === m.id && loadedKey.split("|")[1] === String(effectiveThreads(m)) && loadedKey.split("|")[2] === effectiveGpuFlag(m));
  var hasErr = lastModelLoadErr && lastModelLoadErr.modelId === m.id && !!lastModelLoadErr.text;
  var isCached = !!modelCachedMap[m.id];
  if (errBox) {
    errBox.hidden = !hasErr;
    errBox.textContent = hasErr ? lastModelLoadErr.text : "";
  }
  if (modelPrepBusy) {
    setPill(badge, "Sedang menyiapkan…", "busy");
    setPill(stBadge, "Menyiapkan model…", "busy");
  } else if (isLoaded) {
    var bLbl = backendLabel(prepInfo);
    setPill(badge, "Siap di memori · " + bLbl, "ready");
    setPill(stBadge, "Siap · " + bLbl, "ready");
    if (stText) stText.textContent = m.label + " aktif di " + bLbl + " (" + prepInfo.envThreads + " thread) — siap memproses audio tanpa tunggu muat ulang.";
  } else if (hasErr) {
    setPill(badge, "Gagal dimuat", "error");
    setPill(stBadge, "Gagal dimuat", "error");
    if (stText) stText.textContent = lastModelLoadErr.text;
  } else if (isCached) {
    setPill(badge, "Tersimpan di perangkat (siap offline)", "cached");
    setPill(stBadge, "Tersimpan · belum aktif", "cached");
    if (stText) stText.textContent = m.label + " sudah tersimpan aman di perangkat dan siap dipakai offline.";
  } else if (isModelBundled(m)) {
    setPill(badge, "Tersedia di paket aplikasi", "");
    setPill(stBadge, "Siap diambil dari paket", "");
    if (stText) stText.textContent = m.label + " (" + m.bytesLabel + ") sudah tersedia di aplikasi dan siap langsung digunakan.";
  } else {
    setPill(badge, "Unduh otomatis saat mulai", "");
    setPill(stBadge, "Unduh otomatis sekali", "");
    if (stText) stText.textContent = m.label + " (" + m.bytesLabel + ") akan diunduh otomatis sekali saat pertama kali proses dimulai, lalu tersimpan di perangkat.";
  }
}
function syncProcessButtons() {
  var goBtn = $("go"), resBtn = $("resume");
  if (!goBtn || !resBtn) return;
  var canRes = typeof resumeValid === "function" && resumeValid();
  var doneAll = typeof isComplete === "function" && isComplete();
  resBtn.hidden = !canRes;
  resBtn.disabled = busy || !source;
  if (canRes && source) {
    var totalP = Math.max(1, Math.ceil(source.samples / PIECE));
    var nextP = Math.min(totalP, pieces.length + 1);
    resBtn.textContent = "Lanjutkan Proses (Bagian " + nextP + "/" + totalP + ")";
    goBtn.textContent = "Ulangi dari Awal";
    goBtn.classList.add("ghost");
    goBtn.classList.remove("primary-cta");
  } else {
    goBtn.classList.remove("ghost");
    goBtn.classList.add("primary-cta");
    if (busy) goBtn.textContent = modelPrepBusy ? "Menyiapkan Model…" : "Sedang Memproses…";
    else if (doneAll) goBtn.textContent = "Proses Ulang";
    else if (pieces.length > 0 && !busy) goBtn.textContent = "Ulangi dari Awal";
    else goBtn.textContent = "Mulai Pisahkan Vokal";
  }
}

function paintIso() {
  var el = $("iso");
  if (!el) return;
  var top = window.top === window.self;
  var iso = !!self.crossOriginIsolated;
  if (iso && self.isSecureContext) {
    el.textContent = "";
    el.hidden = true;
    return;
  }
  el.hidden = false;
  var t = !self.isSecureContext
    ? "Bukan HTTPS. Buka aplikasi melalui alamat HTTPS agar semua fitur audio berjalan optimal."
    : (top
      ? "Mode multi-thread belum aktif (1 thread). Muat ulang halaman lewat HTTPS untuk kecepatan penuh."
      : "Halaman berada di dalam frame; multi-thread mungkin tidak tersedia.");
  el.textContent = t;
}
function paintDetail() {
  var m = currentModel();
  $("detail").textContent = m.note;
  var mn = $("detailModelName");
  if (mn) mn.textContent = m.label + " — " + m.bytesLabel;
  var specs = $("detailModelSpecs");
  if (specs) {
    specs.replaceChildren();
    var arch = m.kind === "spleeter" ? "Spleeter (2-stem mask vokal)" : "MDX-Net (vokal)";
    var prec = /fp16/i.test(m.label) ? "FP16 (ringan)" : "FP32 (penuh)";
    var loadedThis = !!(worker && prepInfo && loadedKey && loadedKey.split("|")[0] === m.id);
    var statusTxt = loadedThis ? ("Aktif (" + backendLabel(prepInfo) + ")") : (modelCachedMap[m.id] ? "Tersimpan di perangkat (siap offline)" : (isModelBundled(m) ? "Tersedia di paket aplikasi" : "Unduh dari HuggingFace saat dipakai"));
    [
      ["Arsitektur", arch],
      ["Presisi bobot", prec],
      ["Ukuran berkas", m.bytesLabel + (m.parts && m.parts.length > 1 ? " (" + m.parts.length + " bagian)" : "")],
      ["Jendela inferensi", subText(m)],
      ["Backend rencana", effectiveGpuFlag(m) === "1" && gpuSupport.state === "ok" ? "WebGPU" : "WASM (" + effectiveThreads(m) + " thread)"],
      ["Status", statusTxt]
    ].forEach(function (pair) {
      var cell = document.createElement("div");
      cell.className = "model-detail-cell";
      var sp = document.createElement("span"); sp.textContent = pair[0];
      var st = document.createElement("strong"); st.textContent = pair[1];
      cell.appendChild(sp); cell.appendChild(st);
      specs.appendChild(cell);
    });
  }
  if (typeof paintModelCard === "function") paintModelCard();
}
/* ---------- WebGPU (opsional, bawaan mati) ---------- */
function gpuFlag() { return gpuEl && gpuEl.checked ? "1" : "0"; }
function effectiveGpuFlag() {
  return gpuFlag();
}
function effectiveThreads() {
  return threadEl.value | 0;
}
function backendLabel(info) {
  if (info && info.backend === "webgpu") return "WebGPU";
  if (info && info.backend === "mixed") return "campuran WebGPU + WASM";
  return "WASM";
}
function paintGpu() {
  var note = $("webgpuNote");
  if (!note) return;
  var bench = $("gpuBench");
  if (bench) bench.disabled = gpuSupport.state !== "ok" || anyBusy();
  if (gpuSupport.state === "checking") {
    gpuEl.disabled = true;
    note.textContent = "Memeriksa dukungan WebGPU…";
    return;
  }
  if (gpuSupport.state !== "ok") {
    gpuEl.checked = false;
    gpuEl.disabled = true;
    note.textContent = "WebGPU tidak tersedia: " + gpuSupport.reason + " Inferensi memakai WASM.";
    return;
  }
  var locked = anyBusy();
  gpuEl.disabled = locked;
  note.textContent = (gpuEl.checked
    ? "WebGPU nyala. Model memakai GPU; operator yang belum didukung GPU otomatis memakai WASM, dan bila GPU gagal sesi kembali ke WASM."
    : "WebGPU mati. Inferensi memakai WASM, jalur bawaan yang sudah teruji.")
    + " Mengubah saklar melepas model; model dimuat ulang saat proses dimulai."
    + (locked ? " Tidak bisa diubah saat proses berjalan." : "");
  syncPipeUi();
}
function syncPipeUi() {
  var m = currentModel();
  if (!m || !spPipeEl || !uvrPipeEl) return;
  var locked = anyBusy();
  var isSp = m.kind === "spleeter";
  var isUvr = m.kind === "mdx";
  var spRow = $("spPipeRow"), uvrRow = $("uvrPipeRow");
  if (spRow) spRow.hidden = !isSp;
  if (uvrRow) uvrRow.hidden = !isUvr;
  if (isSp) {
    spPipeEl.disabled = locked;
    spPipeEl.checked = spPipePref;
    spDepthEl.disabled = locked || !spPipePref;
    uvrPipeEl.checked = false;
    uvrPipeEl.disabled = true;
    if (uvrDepthEl) uvrDepthEl.disabled = true;
    var spN = $("spPipeNote");
    if (spN) spN.textContent = IS_MOBILE
      ? "Mempercepat proses Spleeter + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU — kualitas audio tetap sama. Aman dipakai di HP modern; jika file sangat panjang terasa berat, turunkan ke 2 jendela atau matikan."
      : "Mempercepat proses Spleeter + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU di dua Worker persisten — kualitas audio tetap sama.";
  } else if (isUvr) {
    spPipeEl.checked = false;
    spPipeEl.disabled = true;
    spDepthEl.disabled = true;
    var uvrN2 = $("uvrPipeNote");
    uvrPipeEl.disabled = locked;
    uvrPipeEl.checked = uvrPipePref;
    if (uvrDepthEl) uvrDepthEl.disabled = locked || !uvrPipePref;
    if (uvrN2) uvrN2.textContent = IS_MOBILE
      ? "Mempercepat proses UVR 9482 / 9703 + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU — kualitas audio tetap sama. Bawaan mobile mati demi stabilitas di HP RAM/GPU terbatas, namun aman dicoba nyalakan di HP modern; matikan kembali jika proses terasa berat atau macet."
      : "Mempercepat proses UVR 9482 / 9703 + WebGPU dengan menjalankan olah audio (STFT/ISTFT) paralel bersama GPU di dua Worker persisten — kualitas audio tetap sama.";
  } else {
    spPipeEl.checked = false; spPipeEl.disabled = true;
    uvrPipeEl.checked = false; uvrPipeEl.disabled = true;
    if (uvrDepthEl) uvrDepthEl.disabled = true;
    spDepthEl.disabled = true;
  }
}
async function detectWebGPU() {
  var r = { state: "no", reason: "", limits: null };
  try {
    if (!self.isSecureContext) r.reason = "halaman harus dibuka lewat https.";
    else if (!navigator.gpu) r.reason = "browser ini belum mendukung WebGPU (gunakan versi browser/OS yang lebih baru).";
    else {
      var adapter = await Promise.race([
        navigator.gpu.requestAdapter(),
        new Promise(function (res) { setTimeout(function () { res("timeout"); }, 4000); })
      ]);
      if (adapter === "timeout") r.reason = "pengecekan GPU melewati batas waktu.";
      else if (!adapter) r.reason = "browser tidak menemukan GPU yang bisa dipakai.";
      else {
        r.state = "ok";
        var lim = adapter.limits || {};
        r.limits = { maxBufferSize: lim.maxBufferSize || 0, maxStorageBufferBindingSize: lim.maxStorageBufferBindingSize || 0 };
      }
    }
  } catch (e) {
    r.state = "no";
    r.reason = "pengecekan gagal (" + ((e && e.message) || e) + ").";
  }
  gpuSupport = r;
  if (r.state === "ok" && !hasSavedWebgpuPref && gpuEl) {
    gpuEl.checked = true;
  }
  paintGpu();
  if (window.VPStudio && typeof window.VPStudio.setEngineStatus === "function") window.VPStudio.setEngineStatus(r.state);
  if (typeof paintQuickSummary === "function") paintQuickSummary();
  if (typeof paintHeavyHint === "function") paintHeavyHint();
  if (typeof paintEta === "function") paintEta();
  if (typeof paintPreset === "function") paintPreset();
  paintDiag();
}
function setupGpuSwitch() {
  spPipeEl.onchange = function () {
    if (anyBusy() || currentModel().kind !== "spleeter") { syncPipeUi(); return; }
    spPipePref = !!spPipeEl.checked;
    saveProcessSettings();
    syncPipeUi();
    if (!spPipeEl.checked) disposeDspPool("pipeline-off");
    if (typeof paintQuickSummary === "function") paintQuickSummary();
    if (typeof paintHeavyHint === "function") paintHeavyHint();
    if (typeof paintEta === "function") paintEta();
    if (typeof paintPreset === "function") paintPreset();
    paintDiag();
  };
  uvrPipeEl.onchange = function () {
    if (anyBusy() || currentModel().kind !== "mdx") { syncPipeUi(); return; }
    uvrPipePref = !!uvrPipeEl.checked;
    saveProcessSettings();
    syncPipeUi();
    if (!uvrPipeEl.checked) disposeDspPool("uvr-pipeline-off");
    if (typeof paintQuickSummary === "function") paintQuickSummary();
    if (typeof paintHeavyHint === "function") paintHeavyHint();
    if (typeof paintEta === "function") paintEta();
    if (typeof paintPreset === "function") paintPreset();
    paintDiag();
  };
  syncPipeUi();
  spDepthEl.onchange = function () {
    if (anyBusy()) { spDepthEl.value = spDepthEl.value === "2" ? "3" : "2"; return; }
    saveProcessSettings();
    if (typeof paintQuickSummary === "function") paintQuickSummary();
    if (typeof paintHeavyHint === "function") paintHeavyHint();
    if (typeof paintEta === "function") paintEta();
    if (typeof paintPreset === "function") paintPreset();
    paintDiag();
  };
  if (uvrDepthEl) uvrDepthEl.onchange = function () {
    if (anyBusy() || currentModel().kind !== "mdx") { syncPipeUi(); return; }
    saveProcessSettings();
    if (typeof paintQuickSummary === "function") paintQuickSummary();
    if (typeof paintHeavyHint === "function") paintHeavyHint();
    if (typeof paintEta === "function") paintEta();
    if (typeof paintPreset === "function") paintPreset();
    paintDiag();
  };

  gpuEl.onchange = function () {
    if (anyBusy()) { gpuEl.checked = !gpuEl.checked; paintGpu(); return; }
    saveProcessSettings();
    if (worker || loadedKey) {
      /* Backend hanya bisa dipilih saat sesi dibuat: Worker lama dibuang (juga melepas memori GPU), sesi baru dibuat saat proses/Siapkan model. */
      killWorker();
      setStatus("Model dilepas karena pengaturan WebGPU berubah.");
      setWarn("WebGPU " + (gpuEl.checked ? "dinyalakan" : "dimatikan") + ". Sesi dibuat ulang otomatis saat proses dimulai, atau tekan Siapkan model.");
      setBusy(false);
    } else {
      disposeDspPool("webgpu-change");
    }
    paintGpu();
    if (typeof paintQuickSummary === "function") paintQuickSummary();
    if (typeof paintHeavyHint === "function") paintHeavyHint();
    if (typeof paintEta === "function") paintEta();
    if (typeof paintPreset === "function") paintPreset();
    paintDiag();
  };
  var bgDuringProcess = false;
  /* Hemat memori saat idle; beri peringatan non-blocking & jaga pemulihan saat proses aktif berpindah ke background. */
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      if (anyBusy()) {
        bgDuringProcess = true;
        if (busy) runWasBackgrounded = true;
        var actBackend = (prepInfo && prepInfo.backend) || (effectiveGpuFlag(currentModel()) === "1" ? "webgpu" : "wasm");
        var bgMsg = window.VPMobile && typeof window.VPMobile.backgroundWarningText === "function"
          ? window.VPMobile.backgroundWarningText(actBackend, IS_MOBILE)
          : "Tab berpindah ke latar belakang saat proses berjalan. Biarkan browser di layar depan agar proses lebih andal; pecahan selesai tetap aman.";
        appendWarn(bgMsg);
        if ($("bgWarnNote") && $("bgWarnBanner")) {
          $("bgWarnNote").textContent = bgMsg;
          $("bgWarnBanner").hidden = false;
        }
      } else if (worker && prepInfo && prepInfo.backend !== "wasm") {
        killWorker();
        appendWarn("Sesi GPU dilepas saat tab di latar belakang untuk menghemat memori. Model dimuat ulang otomatis saat proses dimulai.");
        setBusy(false);
        paintDiag();
      }
    } else if (bgDuringProcess) {
      bgDuringProcess = false;
      if (!anyBusy() && typeof syncProcessButtons === "function") syncProcessButtons();
    }
  });
  $("gpuBench").onclick = runGpuBench;
  setTimeout(detectWebGPU, 0);
}
/* ---------- Uji banding WASM dan WebGPU (15 detik) ---------- */
function compareStereo(aL, aR, bL, bR) {
  var n = Math.min(aL.length, aR.length, bL.length, bR.length), peak = 0, sd = 0, sa = 0;
  for (var c = 0; c < 2; c++) {
    var a = c ? aR : aL, b = c ? bR : bL;
    for (var i = 0; i < n; i++) {
      var d = a[i] - b[i], ad = d < 0 ? -d : d;
      if (ad > peak) peak = ad;
      sd += d * d; sa += a[i] * a[i];
    }
  }
  var cnt = n * 2;
  var rmsD = cnt ? Math.sqrt(sd / cnt) : 0, rmsA = cnt ? Math.sqrt(sa / cnt) : 0;
  var snr = rmsD === 0 ? Infinity : (rmsA > 0 ? 20 * Math.log10(rmsA / rmsD) : NaN);
  return { samples: n, peak: peak, rmsDiff: rmsD, rmsRef: rmsA, snrDb: snr };
}
function benchVerdict(snr) {
  if (snr !== snr) return "tidak bisa dinilai (hasil acuan hening)";
  if (snr === Infinity) return "identik";
  if (snr >= 40) return "praktis identik";
  if (snr >= 25) return "beda kecil, kemungkinan sulit terdengar";
  return "beda cukup besar; dengarkan dulu sebelum memakai WebGPU untuk hasil akhir";
}
async function benchMemory() {
  try {
    if (self.crossOriginIsolated && performance.measureUserAgentSpecificMemory) {
      var m = await performance.measureUserAgentSpecificMemory();
      return m && m.bytes ? m.bytes : null;
    }
  } catch (e) {}
  return null;
}
async function benchSession(model, threads, gpu, signal) {
  killWorker();
  worker = new Worker("worker.js?v=" + ASSET_V);
  worker.onmessage = onWorkerMessage;
  worker.onerror = function (e) {
    var err = new Error(e.message || "Worker gagal dimuat");
    if (pending) { pending.reject(err); pending = null; }
  };
  var ready = waitOp("inited");
  worker.postMessage({ op: "init", threads: threads, webgpu: gpu, mobile: IS_MOBILE });
  await ready;
  if (model.parts.length > 1) {
    var began = waitOp("loadBegan");
    worker.postMessage({ op: "loadBegin", kind: model.kind, cfg: model.cfg || null });
    await began;
    for (var i = 0; i < model.parts.length; i++) {
      var part = await fetchPart(model.parts[i], signal);
      var partWait = waitOp("partLoaded");
      worker.postMessage({ op: "loadPart", part: part }, [part.buf]);
      part.buf = null;
      await partWait;
    }
    var committed = waitOp("loaded");
    worker.postMessage({ op: "loadCommit" });
    return await committed;
  }
  var fetched = [];
  for (var j = 0; j < model.parts.length; j++) fetched.push(await fetchPart(model.parts[j], signal));
  var xfer = fetched.map(function (p) { return p.buf; });
  var loaded = waitOp("loaded");
  worker.postMessage({ op: "load", kind: model.kind, cfg: model.cfg || null, parts: fetched }, xfer);
  var info = await loaded;
  fetched.forEach(function (p) { p.buf = null; });
  return info;
}
async function benchRun(span, ss, sl) {
  var pcm = await source.read(span.bufStart, span.bufEnd - span.bufStart);
  var l = pcm.l, r = pcm.r;
  var wait = waitOp("result");
  var t0 = performance.now();
  worker.postMessage({ op: "runRange", piece: 0, sub: 0, subCount: 1, bufStart: span.bufStart, outStart: ss, outLen: sl, l: l, r: r }, [l.buffer, r.buffer]);
  var res = await wait;
  return { ms: performance.now() - t0, res: res };
}
function benchReport(rep) {
  var L = [];
  L.push("Uji banding " + num(rep.sec, 0) + " detik · " + rep.model + " · " + rep.threads + " thread · " + rep.name);
  rep.rows.forEach(function (r) {
    L.push(r.label + ": sesi " + num(r.loadMs / 1000, 1) + " dtk · jalan pertama " + num(r.run1 / 1000, 1) + " dtk · jalan kedua " + num(r.run2 / 1000, 1)
      + " dtk · RTF " + num(r.run2 / 1000 / rep.sec, 2) + (r.mem ? " · memori halaman " + mb(r.mem) : ""));
    if (r.bd) {
      L.push("   rincian jalan kedua: " + bdText(r.bd).replace(/ · baca audio [^·]*· tulis hasil [^·]*· /, " · "));
      if (r.bd.chunks) L.push("   " + r.bd.chunks + " chunk · " + num(r.bd.wall / r.bd.chunks, 0) + " md/chunk");
      if (r.bd.splits) L.push("   " + r.bd.splits + " split · padding nol " + num((1 - r.bd.frames / (r.bd.splits * 512)) * 100, 1) + "%");
    }
  });
  var w = rep.rows[0], g = rep.rows[1];
  if (g && g.backend === "wasm") {
    L.push("WebGPU tidak aktif pada uji ini" + (g.note ? ": " + g.note : ".") + " Tidak ada perbandingan.");
  } else if (g && rep.cmp) {
    var sp = w.run2 / g.run2;
    L.push("Kecepatan (jalan kedua): WebGPU " + num(sp, 1) + "× " + (sp >= 1 ? "lebih cepat" : "(lebih lambat)") + " dari WASM.");
    L.push("Selisih hasil vokal WebGPU terhadap WASM: puncak " + num(rep.cmp.peak, 4) + " · RMS " + num(rep.cmp.rmsDiff, 5)
      + " · SNR " + (isFinite(rep.cmp.snrDb) ? num(rep.cmp.snrDb, 1) + " dB" : "tak terhingga") + " → " + benchVerdict(rep.cmp.snrDb) + ".");
    if (g.backend === "mixed") L.push("Sebagian bagian model memakai WASM karena sesi GPU-nya gagal" + (g.note ? " (" + g.note + ")" : "") + ".");
  }
  L.push("Jalan pertama termasuk pemanasan (kompilasi shader). " + (rep.rows.some(function (r) { return r.mem; }) ? "Memori halaman dari Chrome tidak mencakup memori GPU. " : "Browser ini tidak melaporkan memori halaman. ") + "Ulangi beberapa kali untuk angka yang stabil.");
  return L.join("\n");
}
async function runGpuBench() {
  var out = $("gpuBenchOut");
  if (anyBusy() || gpuSupport.state !== "ok") return;
  if (!source) { out.textContent = "Pilih berkas audio dulu; uji memakai 15 detik dari tengah berkas."; return; }
  var model = currentModel(), threads = effectiveThreads(model);
  var total = source.samples;
  var ss = Math.max(0, Math.floor((total / 2) / SUB) * SUB);
  if (ss + 2 * SR > total) ss = 0;
  var sl = Math.min(SUB, total - ss);
  var span = spanFor(model, ss, sl, total);
  var rows = [], outs = [];
  setBusy(true); setErr(null); setWarn(""); stopFlag = false;
  modelFetchController = new AbortController();
  try {
    var modes = [false, true];
    for (var m = 0; m < modes.length; m++) {
      if (stopFlag) break;
      var tag = "Uji " + (modes[m] ? "WebGPU" : "WASM") + " (" + (m + 1) + "/2): ";
      out.textContent = tag + "menyiapkan model…";
      var info = await benchSession(model, threads, modes[m], modelFetchController.signal);
      var row = { label: backendLabel(info), backend: info.backend, loadMs: info.loadMs, note: info.gpuNote || "" };
      out.textContent = tag + "jalan pertama…";
      var r1 = await benchRun(span, ss, sl);
      r1.res.l = null; r1.res.r = null;
      out.textContent = tag + "jalan kedua…";
      var r2 = await benchRun(span, ss, sl);
      row.run1 = r1.ms; row.run2 = r2.ms;
      row.bd = { wall: r2.ms, stft: r2.res.stftMs, vocal: r2.res.vocalMs, guide: r2.res.guideMs, istft: r2.res.istftMs, read: 0, write: 0, chunks: r2.res.chunks, splits: r2.res.splits || 0, frames: r2.res.frames || 0 };
      row.mem = await benchMemory();
      outs.push({ l: r2.res.l, r: r2.res.r });
      rows.push(row);
    }
    if (stopFlag || rows.length < 2) { out.textContent = "Uji dihentikan."; }
    else {
      var cmp = rows[1].backend !== "wasm" ? compareStereo(outs[0].l, outs[0].r, outs[1].l, outs[1].r) : null;
      out.textContent = benchReport({ sec: sl / SR, model: model.label, threads: threads, name: source.name || "audio", rows: rows, cmp: cmp });
    }
  } catch (e) {
    out.textContent = (e && e.cancel) || stopFlag ? "Uji dihentikan." : "Uji gagal: " + ((e && e.message) || e);
  } finally {
    outs = null;
    modelFetchController = null;
    if (hardCancelTimer) { clearTimeout(hardCancelTimer); hardCancelTimer = 0; hardCancelTarget = null; }
    killWorker();
    setStatus("Uji banding selesai. Model dimuat ulang saat proses dimulai.");
    setBusy(false);
    paintDiag();
  }
}
function setupThreadOptions() {
  var hw = Math.max(1, navigator.hardwareConcurrency || 1);
  var shared = !!(self.crossOriginIsolated && typeof SharedArrayBuffer === "function");
  var maxOpt = IS_MOBILE ? 3 : Math.max(3, Math.min(8, hw));
  threadEl.replaceChildren();
  for (var t = 1; t <= maxOpt; t++) {
    var option = document.createElement("option");
    option.value = String(t); option.textContent = String(t) + (t === 1 ? " thread" : " threads");
    threadEl.appendChild(option);
  }
  threadEl.value = String(IS_MOBILE ? 1 : 2);
  $("threadNote").textContent = shared
    ? "Pilihan 1–" + maxOpt + " threads tersedia. Browser melaporkan " + hw + " logical processor; hasil kecepatan dan suhu bergantung perangkat."
    : "Pilihan 1–" + maxOpt + " tetap tersedia. Tanpa isolasi lintas-origin/SharedArrayBuffer, WASM hanya dapat mengaktifkan 1 thread; pilihan pengguna tetap tersimpan dan tidak mengubah kualitas model.";
}

MODELS.forEach(function (m) {
  var o = document.createElement("option");
  o.value = m.id;
  o.textContent = m.label + " — " + m.bytesLabel;
  modelEl.appendChild(o);
});
modelEl.selectedIndex = Math.max(0, modelIndexById("sp32"));
setupThreadOptions();
restoreProcessSettings();
setupGpuSwitch();
paintIso();
paintDetail();
renderList();
refreshModelCacheMap();

function paintModelSession() {
  var el = $("modelSessionNote");
  if (el) {
    if (busy) {
      el.textContent = "Sedang menyiapkan atau memproses model…";
    } else if (worker && prepInfo) {
      var mLabel = currentModel().label;
      if (loadedKey) {
        var mid = loadedKey.split("|")[0];
        for (var i = 0; i < MODELS.length; i++) if (MODELS[i].id === mid) { mLabel = MODELS[i].label; break; }
      }
      el.textContent = "Sesi aktif di RAM/GPU: " + mLabel + " (" + backendLabel(prepInfo) + "). Tekan Lepas model untuk membebaskan memori.";
    } else if (worker) {
      el.textContent = "Worker model aktif di RAM. Tekan Lepas model untuk membebaskan memori.";
    } else {
      el.textContent = "Tidak ada model aktif di RAM — dimuat otomatis saat proses dimulai (atau sudah dilepas otomatis saat pindah tab).";
    }
  }
  if (typeof paintModelCard === "function") paintModelCard();
  if (typeof paintQuickSummary === "function") paintQuickSummary();
}
/* ---------- v10.22.1: Ringkasan 1 baris, tips stabilitas mobile, & RTF tersimpan per model ---------- */
var RTF_STORE_KEY = "musicremover-v1-rtf-v1";
var rtfStore = (function () {
  try {
    var o = JSON.parse(localStorage.getItem(RTF_STORE_KEY) || "{}");
    return (o && typeof o === "object" && !Array.isArray(o)) ? o : {};
  } catch (e) { return {}; }
})();
function rtfBackendTag(model) {
  var m = model || currentModel();
  var gOn = !!(effectiveGpuFlag(m) === "1" && gpuSupport.state === "ok");
  if (!gOn) return "wasm";
  if (m && m.kind === "spleeter") return spPipePref ? ("webgpu-sp" + (spDepthEl ? spDepthEl.value : "3")) : "webgpu-sp0";
  if (m && m.kind === "mdx") return uvrPipePref ? ("webgpu-uvr" + (uvrDepthEl ? uvrDepthEl.value : "2")) : "webgpu-uvr0";
  return "webgpu";
}
function rtfKey(modelId, threads, btag) {
  return String(modelId) + "|" + String(threads) + "|" + String(btag);
}
function recordPersistedRtf(modelId, threads, btag, rtfVal) {
  if (!(rtfVal > 0 && isFinite(rtfVal))) return;
  var k = rtfKey(modelId, threads, btag);
  var arr = Array.isArray(rtfStore[k]) ? rtfStore[k].slice() : [];
  arr.push(Number(rtfVal.toFixed(4)));
  if (arr.length > 8) arr = arr.slice(arr.length - 8);
  rtfStore[k] = arr;
  var keys = Object.keys(rtfStore);
  if (keys.length > 30) { delete rtfStore[keys[0]]; }
  try { localStorage.setItem(RTF_STORE_KEY, JSON.stringify(rtfStore)); } catch (e) {}
}
function lookupPersistedRtf(modelId, threads, btag) {
  var exact = rtfStore[rtfKey(modelId, threads, btag)];
  if (Array.isArray(exact) && exact.length) {
    return { rtf: (typeof VPM !== "undefined" && VPM.median) ? VPM.median(exact) : exact[exact.length - 1], runs: exact.length, exact: true };
  }
  var pooled = [];
  Object.keys(rtfStore).forEach(function (k) {
    if (k.indexOf(modelId + "|") === 0 && k.slice(-btag.length - 1) === "|" + btag && Array.isArray(rtfStore[k])) {
      pooled = pooled.concat(rtfStore[k]);
    }
  });
  if (pooled.length) return { rtf: (typeof VPM !== "undefined" && VPM.median) ? VPM.median(pooled) : pooled[pooled.length - 1], runs: pooled.length, exact: false };
  return null;
}
function activePerfSummaryText() {
  var m = currentModel();
  var gOn = !!(effectiveGpuFlag(m) === "1" && gpuSupport.state === "ok");
  var bTxt = gOn ? "WebGPU" : "WASM";
  if (gOn && m && m.kind === "spleeter") {
    bTxt += spPipePref ? (" · Pipeline " + (spDepthEl ? spDepthEl.value : "3") + " jendela") : " · Pipeline mati";
  } else if (gOn && m && m.kind === "mdx") {
    bTxt += uvrPipePref ? (" · Pipeline " + (uvrDepthEl ? uvrDepthEl.value : "2") + " chunk") : " · Pipeline mati";
  }
  return bTxt;
}
function paintQuickSummary() {
  var el = $("quickConfigNote");
  if (!el) return;
  var m = currentModel();
  var pcs = $("pcsel");
  var segTxt = pcs && pcs.value === "custom" ? (($("pccustom").value || "3") + " mnt") : (pcs ? selectedText(pcs) : "2 menit");
  var sessTxt = busy ? "Memproses…" : (worker && prepInfo ? ("Sesi siap (" + backendLabel(prepInfo) + ")") : "Sesi belum dimuat");
  el.textContent = "Aktif: " + activePerfSummaryText() + " · " + effectiveThreads(m) + " thread · Segmen " + segTxt + " · " + sessTxt;
}
function paintHeavyHint() {
  var el = $("heavyHint");
  if (!el) return;
  var pcs = $("pcsel");
  var pieceVal = pcs ? pcs.value : "2";
  var durSec = (source && source.samples) ? (source.samples / SR) : 0;
  var tips = [];
  if (IS_MOBILE && pieceVal === "0" && (durSec === 0 || durSec >= 240)) {
    tips.push("Tips stabilitas: 'Tanpa pecah' menyimpan seluruh hasil sekaligus. Untuk audio panjang di HP/tablet, segmen 1–2 menit lebih aman.");
  }
  if (tips.length) {
    el.textContent = tips.join(" ");
    el.hidden = false;
  } else {
    el.textContent = "";
    el.hidden = true;
  }
}

function setBusy(on) {
  busy = on;
  $("prep").disabled = on || !source;
  $("go").disabled = on || !source;
  $("stop").disabled = !on;
  $("drop").disabled = on || !worker;
  paintModelSession();
  $("file").disabled = on;
  modelEl.disabled = on;
  threadEl.disabled = on;
  paintGpu();
  $("pcsel").disabled = on;
  $("pccustom").disabled = on;
  $("merge").disabled = on || pieces.length < 2;
  updateExportUi();
  updateBatchUi();
  updateResumeUi();
  updateSourceUi();
  updateFlowUi();
}

function renderList() {
  var ul = $("list");
  ul.replaceChildren();
  var badge = $("resultSummaryBadge");
  if (badge) {
    if (!pieces.length) setPill(badge, "Belum ada hasil", "idle");
    else setPill(badge, pieces.length + " bagian · Hasil Vokal", "ready");
  }
  if (!pieces.length) {
    var empty = document.createElement("li");
    empty.className = "sub";
    empty.textContent = "Belum ada hasil vokal.";
    ul.appendChild(empty);
  }
  pieces.forEach(function (rec) {
    var li = document.createElement("li");
    li.className = "result-list-item";
    var head = document.createElement("div");
    head.className = "result-item-head";
    var title = document.createElement("span");
    title.className = "result-item-title";
    title.textContent = "Bagian " + rec.n + " · " + clock(rec.startSec) + "–" + clock(rec.endSec);
    var pill = document.createElement("span");
    pill.className = "status-pill";
    pill.setAttribute("data-tone", "ready");
    pill.textContent = "Hasil Vokal";
    head.appendChild(title);
    head.appendChild(pill);
    var meta = document.createElement("p");
    meta.className = "result-item-meta";
    meta.textContent = "RTF " + num(rec.rtf, 2) + " · " + mb(rec.bytes)
      + (rec.storage === "OPFS" ? " · OPFS" : (rec.storage === "IndexedDB" ? " · IndexedDB" : " · di memori"));
    var showWav = typeof sourceAllowsWavExport === "function" ? sourceAllowsWavExport() : false;
    li.appendChild(head); li.appendChild(meta);
    if (showWav) {
      var row = document.createElement("div"); row.className = "track-actions";
      var dl = document.createElement("button"); dl.type = "button"; dl.className = "ghost"; dl.textContent = "Unduh WAV"; dl.setAttribute("data-action", "download"); dl.setAttribute("aria-label", "Unduh WAV bagian " + rec.n);
      dl.onclick = function () { downloadRec(rec, "vokal"); };
      row.appendChild(dl);
      li.appendChild(row);
    }
    ul.appendChild(li);
  });
  var allowWav = typeof sourceAllowsWavExport === "function" ? sourceAllowsWavExport() : false;
  var mergeBox = $("merge") ? $("merge").closest(".merge-box") : null;
  if (mergeBox) mergeBox.hidden = !allowWav;
  $("merge").disabled = busy || pieces.length < 2 || !allowWav;
  updateResumeUi();
  var bytes = pieces.reduce(function (sum, rec) { return sum + rec.bytes; }, 0);
  $("mergeNote").textContent = pieces.length < 2
    ? "Gabung aktif setelah ada minimal 2 bagian. Hasil vokal digabung tanpa inferensi ulang."
    : pieces.length + " bagian vokal, total sekitar " + mb(bytes) + ".";
  updateExportUi();
  updateFlowUi();
}

modelEl.onchange = function () {
  saveProcessSettings();
  applyPiece();
  syncPipeUi();
  if (loadedKey && loadedKey.split("|")[0] !== currentModel().id) {
    if (!anyBusy()) disposeDspPool("model-change");
    setWarn("Model berubah. Model baru dimuat otomatis (dari cache browser bila ada) saat proses dimulai, atau tekan Siapkan model.");
    loadedKey = "";
    $("go").disabled = busy || !source;
  } else if (!anyBusy() && currentModel().kind !== "spleeter" && currentModel().kind !== "mdx") {
    disposeDspPool("model-no-pipeline");
  }
  paintDetail();
  if (typeof paintQuickSummary === "function") paintQuickSummary();
  if (typeof paintHeavyHint === "function") paintHeavyHint();
  if (typeof paintEta === "function") paintEta();
  paintDiag();
  updateResumeUi();
};
threadEl.onchange = function () {
  saveProcessSettings();
  if (loadedKey) {
    if (!anyBusy()) disposeDspPool("thread-change");
    setWarn("Jumlah thread berubah. Sesi dibuat ulang otomatis saat proses dimulai, atau tekan Siapkan model (WASM hanya bisa diatur saat sesi dibuat).");
    loadedKey = "";
    $("go").disabled = busy || !source;
  }
  if (typeof paintQuickSummary === "function") paintQuickSummary();
  if (typeof paintEta === "function") paintEta();
  paintDiag();
  updateResumeUi();
};

function onWorkerMessage(ev) {
  var m = ev.data;
  if (!m) return;
  if (m.op === "progress") { setStatus(m.msg); return; }
  if (!pending) return;
  if (m.op === "error") {
    var err = new Error((m.message || "Worker gagal") + (m.stage ? " [Tahap: " + m.stage + "]" : ""));
    err.cancel = !!m.cancel;
    err.stage = m.stage || "";
    if (m.stack) err.stack = m.stack;
    pending.reject(err);
    pending = null;
    return;
  }
  if (m.op === pending.op) { pending.resolve(m); pending = null; }
}
function waitOp(op) {
  return new Promise(function (resolve, reject) { pending = { op: op, resolve: resolve, reject: reject }; });
}
function getDspPool() {
  if (!dspPool && window.DspPool) {
    dspPool = window.DspPool.create({
      url: function () { return "dsp-worker.js?v=" + ASSET_V; },
      epochNow: function () { return window.FirstProc ? FirstProc.epochNow() : null; }
    });
  }
  return dspPool;
}
var dspPoolIdleTimer = 0;
function cancelDspPoolIdleDispose() {
  if (dspPoolIdleTimer) { clearTimeout(dspPoolIdleTimer); dspPoolIdleTimer = 0; }
}
function disposeDspPool(reason) {
  cancelDspPoolIdleDispose();
  if (dspPool) {
    try { dspPool.dispose(reason || "dispose"); } catch (e) {}
  }
}
function scheduleDspPoolIdleDispose(delayMs) {
  cancelDspPoolIdleDispose();
  if (!dspPool) return;
  var ms = delayMs > 0 ? delayMs : (IS_MOBILE ? 15000 : 45000);
  dspPoolIdleTimer = setTimeout(function () {
    dspPoolIdleTimer = 0;
    if (!anyBusy()) disposeDspPool("idle-after-run");
  }, ms);
}
var workerInitKey = "";
function killWorker() {
  pending = null;
  if (worker) {
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
    worker = null;
  }
  disposeDspPool("kill-worker");
  uvrLastChunk = null;
  loadedKey = "";
  workerInitKey = "";
  prepInfo = null;
  if (typeof paintModelSession === "function") paintModelSession();
}

function openFallbackDb() {
  return window.MRStorage.openFallbackDb();
}
function fallbackDbRequest(mode, action, key, value) {
  return window.MRStorage.fallbackDbRequest(mode, action, key, value);
}
async function clearStore() {
  resumeInfo = null;
  uvrLastChunk = null;
  if (typeof abSwitchToken !== "undefined") abSwitchToken++;
  if (typeof clearAbVocalFallback === "function") clearAbVocalFallback();
  var pl = $("player");
  if (pl) {
    try { pl.pause(); } catch (e) {}
    if (pl.getAttribute("src")) {
      pl.removeAttribute("src");
      try { pl.load(); } catch (e) {}
    }
  }
  if (typeof revokeAudioUrl === "function") revokeAudioUrl();
  if (typeof resetXtrimPlayer === "function") resetXtrimPlayer();
  pieces.forEach(function (rec) { rec.blob = null; rec.handle = null; rec.dbKey = null; });
  pieces = [];
  encodedCache = null;
  if (typeof abVocalRec !== "undefined") abVocalRec = null;
  await window.MRStorage.clearOpfsDir();
  try { await fallbackDbRequest("readwrite", "clear"); } catch (e) {}
  renderList();
}
/* Release the previous source/result workspace without touching activity history or
   the loaded ONNX model cache. Keep this shared by file replacement and link changes. */
async function clearAudioWorkspace() {
  releaseSourceBuffers(source);
  source = null;
  modelUsed = "";
  lastProcessingSummary = null;
  if (typeof lastBatchZip !== "undefined" && lastBatchZip) {
    lastBatchZip = null;
    if (typeof syncAuxUi === "function") syncAuxUi();
  }
  if (typeof revokeAbOrigUrl === "function") revokeAbOrigUrl();
  if (audioUrl) { try { URL.revokeObjectURL(audioUrl); } catch (e) {} audioUrl = ""; }
  var player = $("player");
  if (player) {
    try { player.pause(); } catch (e) {}
    player.removeAttribute("src");
    try { player.load(); } catch (e) {}
  }
  $("processTime").textContent = "Sumber sebelumnya dibersihkan.";
  await clearStore();
}

/* ----- MP4 / AAC, dipotong per rentang, tidak dimuat utuh ----- */
var tp = function (n) { return String.fromCharCode(n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255); };
function boxes(d, s, e, fn) {
  while (s + 8 <= e) {
    var z = d.getUint32(s), h = 8, t = tp(d.getUint32(s + 4));
    if (z === 1) { z = Number(d.getBigUint64(s + 8)); h = 16; }
    else if (z === 0) z = e - s;
    if (z < h) return;
    fn(t, s + h, Math.min(s + z, e));
    s += z;
  }
}
function kid(d, b, t) {
  if (!b) return null;
  var hit = null;
  boxes(d, b.s, b.e, function (tt, s, e) { if (tt === t && !hit) hit = { s: s, e: e }; });
  return hit;
}
async function demux(f) {
  var pos = 0, mo = null;
  while (pos + 8 <= f.size) {
    var d = new DataView(await f.slice(pos, pos + 16).arrayBuffer());
    var z = d.getUint32(0), h = 8, t = tp(d.getUint32(4));
    if (z === 1 && d.byteLength >= 16) { z = Number(d.getBigUint64(8)); h = 16; }
    else if (z === 0) z = f.size - pos;
    if (z < h) break;
    if (t === "moov") { mo = [pos + h, pos + z]; break; }
    pos += z;
  }
  if (!mo) { var e = new Error("NOMP4"); e.nomp4 = true; throw e; }
  var dv = new DataView(await f.slice(mo[0], mo[1]).arrayBuffer());
  var trak = null, mdia = null;
  boxes(dv, 0, dv.byteLength, function (tt, s, e) {
    if (tt !== "trak" || trak) return;
    var box = { s: s, e: e };
    var m = kid(dv, box, "mdia"), hd = kid(dv, m, "hdlr");
    if (hd && tp(dv.getUint32(hd.s + 8)) === "soun") { trak = box; mdia = m; }
  });
  if (!trak) { var ea = new Error("Berkas ini tidak punya trek audio."); ea.noaudio = true; throw ea; }
  var mh = kid(dv, mdia, "mdhd");
  var rate = dv.getUint32(mh.s + (dv.getUint8(mh.s) === 1 ? 20 : 12));
  var minf = kid(dv, mdia, "minf");
  var stbl = kid(dv, minf, "stbl"), sd = kid(dv, stbl, "stsd");
  var es = sd.s + 8, ee = Math.min(es + dv.getUint32(es), sd.e), ety = tp(dv.getUint32(es + 4));
  if (ety !== "mp4a") throw new Error("Kodek audio '" + ety.trim() + "' tidak didukung. Butuh AAC di MP4/MOV, atau berkas pendek di bawah 40 MB.");
  var p = -1;
  for (var i = es + 8; i + 4 <= ee; i++) if (dv.getUint32(i) === 0x65736473) { p = i + 8; break; }
  if (p < 0) throw new Error("Deskripsi AAC (esds) tidak ketemu.");
  function desc() {
    var tag = dv.getUint8(p++), len = 0, b;
    do { b = dv.getUint8(p++); len = (len << 7) | (b & 127); } while (b & 128);
    return tag;
  }
  if (desc() !== 3) throw new Error("Struktur AAC tidak dikenali.");
  p += 2;
  var fl = dv.getUint8(p++);
  if (fl & 128) p += 2;
  if (fl & 64) p += dv.getUint8(p) + 1;
  if (fl & 32) p += 2;
  if (desc() !== 4) throw new Error("Struktur AAC tidak dikenali.");
  var oti = dv.getUint8(p); p += 13;
  var isMp3 = oti === 0x6b || oti === 0x69;
  var ot = 2, fi = 0, ch = 2, sbr = false;
  if (!isMp3) {
    if (oti !== 0x40 && oti !== 0x66 && oti !== 0x67 && oti !== 0x68) throw new Error("Audio ini bukan AAC atau MP3 (object type 0x" + oti.toString(16) + ").");
    if (desc() !== 5) throw new Error("AudioSpecificConfig tidak ketemu.");
    var b0 = dv.getUint8(p), b1 = dv.getUint8(p + 1);
    ot = b0 >> 3; fi = ((b0 & 7) << 1) | (b1 >> 7); ch = (b1 >> 3) & 15;
    if (ot === 31 || fi > 12 || ch < 1 || ch > 7) throw new Error("Profil AAC ini tidak didukung.");
    sbr = ot === 5 || ot === 29;
    if (sbr) ot = 2;
  }
  var zs = kid(dv, stbl, "stsz"), nF = dv.getUint32(zs.s + 8), uni = dv.getUint32(zs.s + 4);
  var sz = new Uint32Array(nF);
  for (var j = 0; j < nF; j++) sz[j] = uni || dv.getUint32(zs.s + 12 + j * 4);
  var sc = kid(dv, stbl, "stsc"), nSc = dv.getUint32(sc.s + 4), first = [], per = [];
  for (var c = 0; c < nSc; c++) { first.push(dv.getUint32(sc.s + 8 + c * 12)); per.push(dv.getUint32(sc.s + 12 + c * 12)); }
  var co = kid(dv, stbl, "stco"), c64 = false;
  if (!co) { co = kid(dv, stbl, "co64"); c64 = true; }
  if (!co) throw new Error("Tabel offset sampel MP4 tidak ketemu.");
  var nC = dv.getUint32(co.s + 4), off = new Float64Array(nF), si = 0, ei = 0;
  for (var chunk = 0; chunk < nC && si < nF; chunk++) {
    while (ei + 1 < nSc && first[ei + 1] <= chunk + 1) ei++;
    var o = c64 ? Number(dv.getBigUint64(co.s + 8 + chunk * 8)) : dv.getUint32(co.s + 8 + chunk * 4);
    for (var k = 0; k < per[ei] && si < nF; k++) { off[si] = o; o += sz[si]; si++; }
  }
  if (si < nF || !nF) throw new Error("MP4 terfragmentasi belum didukung. Ekspor ulang sebagai MP4 biasa.");
  var skip = 0, edts = kid(dv, trak, "edts"), el = kid(dv, edts, "elst");
  if (el) {
    var v = dv.getUint8(el.s), n = dv.getUint32(el.s + 4), q = el.s + 8;
    for (var e2 = 0; e2 < n; e2++) {
      var mt = v ? Number(dv.getBigInt64(q + 8)) : dv.getInt32(q + 4);
      q += v ? 20 : 12;
      if (mt >= 0) { skip = mt; break; }
    }
  }
  if (!rate) throw new Error("Skala waktu trek audio nol.");
  return { f: f, nF: nF, sz: sz, off: off, rate: rate, ot: ot, fi: fi, ch: ch, skip: skip, mp3: isMp3, spf: isMp3 ? (rate >= 32000 ? 1152 : 576) : (sbr ? 2048 : 1024) };
}
async function adtsRange(m, a, b) {
  var tot = 0, i;
  if (m.mp3) {
    for (i = a; i < b; i++) tot += m.sz[i];
    var mo = new Uint8Array(tot), mw = 0;
    i = a;
    while (i < b) {
      var mj = i, me = m.off[i] + m.sz[i];
      while (mj + 1 < b && m.off[mj + 1] === me) { mj++; me += m.sz[mj]; }
      var mr = new Uint8Array(await m.f.slice(m.off[i], me).arrayBuffer());
      mo.set(mr, mw); mw += mr.length;
      i = mj + 1;
    }
    return mo;
  }
  for (i = a; i < b; i++) tot += m.sz[i] + 7;
  var out = new Uint8Array(tot), w = 0;
  i = a;
  while (i < b) {
    var j = i, end = m.off[i] + m.sz[i];
    while (j + 1 < b && m.off[j + 1] === end) { j++; end += m.sz[j]; }
    var raw = new Uint8Array(await m.f.slice(m.off[i], end).arrayBuffer()), r = 0;
    for (var k = i; k <= j; k++) {
      var n = m.sz[k], L = n + 7;
      out[w] = 255; out[w + 1] = 241;
      out[w + 2] = ((m.ot - 1) << 6) | (m.fi << 2) | (m.ch >> 2);
      out[w + 3] = ((m.ch & 3) << 6) | (L >> 11);
      out[w + 4] = (L >> 3) & 255;
      out[w + 5] = ((L & 7) << 5) | 31;
      out[w + 6] = 252;
      out.set(raw.subarray(r, r + n), w + 7);
      w += L; r += n;
    }
    i = j + 1;
  }
  return out;
}
function resampleChannel(src, from, to) {
  return Exporter.resampleFloat(src, from, to);
}
function wrapResampled(audio) {
  var chans = [];
  for (var c = 0; c < audio.numberOfChannels; c++) chans.push(resampleChannel(audio.getChannelData(c), audio.sampleRate, SR));
  return {
    numberOfChannels: chans.length, length: chans[0].length, sampleRate: SR, _resampled: true,
    getChannelData: function (i) { return chans[i]; }
  };
}
async function decodeTo44100(buf) {
  var bytes = buf instanceof ArrayBuffer ? buf : buf.buffer;
  try {
    var ctx = new OfflineAudioContext(2, 1, SR);
    var audio = await ctx.decodeAudioData(bytes.slice(0));
    if (audio.sampleRate === SR) return audio;
    return wrapResampled(audio);
  } catch (e1) {
    try {
      var ctx2 = new OfflineAudioContext(2, 1, 48000);
      var audio2 = await ctx2.decodeAudioData(bytes.slice(0));
      if (audio2.sampleRate === SR) return audio2;
      return wrapResampled(audio2);
    } catch (e2) {
      throw new Error("Browser tidak bisa membaca audio ini. " + (e2 && e2.message || e2));
    }
  }
}
function copyInto(dstL, dstR, dstAt, srcL, srcR, srcAt, count) {
  var n = count;
  if (srcAt < 0) { n += srcAt; dstAt -= srcAt; srcAt = 0; }
  if (n <= 0) return 0;
  n = Math.min(n, srcL.length - srcAt, dstL.length - dstAt);
  if (n <= 0) return 0;
  dstL.set(srcL.subarray(srcAt, srcAt + n), dstAt);
  dstR.set(srcR.subarray(srcAt, srcAt + n), dstAt);
  return n;
}
async function readMp4(mp, from, len) {
  var L = new Float32Array(len), R = new Float32Array(len);
  var frameDur = mp.spf / mp.rate;
  var skipSec = Math.max(0, mp.skip / mp.rate);
  var t0 = skipSec + from / SR;
  var t1 = skipSec + (from + len) / SR;
  if (t1 <= skipSec) return { l: L, r: R };
  var f0 = Math.max(0, Math.floor(t0 / frameDur) - 8);
  var f1 = Math.min(mp.nF, Math.ceil((t1 + 0.4) / frameDur) + 1);
  if (f1 <= f0) return { l: L, r: R };
  var adts = await adtsRange(mp, f0, f1);
  var audio = await decodeTo44100(adts.buffer);
  var srcL = audio.getChannelData(0);
  var srcR = audio.numberOfChannels > 1 ? audio.getChannelData(1) : srcL;
  var i0 = Math.round((t0 - f0 * frameDur) * SR);
  copyInto(L, R, 0, srcL, srcR, i0, len);
  if (source && (audio._resampled || mp.rate !== SR)) source.resampled = true;
  return { l: L, r: R };
}
function takeHeld(held, from, len) {
  var L = new Float32Array(len), R = new Float32Array(len);
  if (held && held.l && from < held.l.length) {
    var n = Math.min(len, held.l.length - from);
    L.set(held.l.subarray(from, from + n));
    R.set(held.r.subarray(from, from + n));
  }
  return { l: L, r: R };
}

async function preflightDuration(file) {
  var url = URL.createObjectURL(file);
  var el = document.createElement(file.type && file.type.indexOf("video/") === 0 ? "video" : "audio");
  try {
    el.preload = "metadata";
    el.muted = true;
    var duration = await new Promise(function (resolve) {
      var settled = false;
      function done(v) { if (settled) return; settled = true; clearTimeout(timer); el.onloadedmetadata = null; el.onerror = null; resolve(v); }
      var timer = setTimeout(function () { done(null); }, 7000);
      el.onloadedmetadata = function () { done(isFinite(el.duration) ? el.duration : null); };
      el.onerror = function () { done(null); };
      el.src = url;
      try { el.load(); } catch (e) { done(null); }
    });
    if (duration == null) {
      throw new Error("Browser tidak dapat membaca durasi sebelum decode. Untuk menjaga RAM, berkas non-MP4 ini tidak diproses. Coba MP4/MOV dengan audio AAC atau format audio yang metadata-nya dapat dibaca browser.");
    }
    if (duration > MAX_HOLD / SR + 0.05) {
      throw new Error("Durasi berkas non-MP4 sekitar " + clock(duration) + ". Batas setelah decode pada perangkat ini adalah " + (MAX_HOLD / SR / 60) + " menit. Untuk audio yang lebih panjang, gunakan MP4/MOV dengan audio AAC.");
    }
    return duration;
  } finally {
    try { el.removeAttribute("src"); el.load(); } catch (e) {}
    URL.revokeObjectURL(url);
  }
}

async function openFile(file) {
  var mp = null, demuxErr = null;
  try { mp = await demux(file); }
  catch (e) { if (e.noaudio) throw e; demuxErr = e; }
  if (mp) {
    var frameDur = mp.spf / mp.rate;
    var playable = mp.nF * frameDur - Math.max(0, mp.skip / mp.rate);
    var samples = Math.max(0, Math.floor(playable * SR));
    if (samples < SR / 5) throw new Error("Audio terlalu pendek (kurang dari 0,2 detik).");
    var piecesN = Math.ceil(samples / PIECE);
    return {
      name: file.name, file: file, samples: samples, pieces: piecesN, resampled: mp.rate !== SR,
      note: "MP4/MOV " + (mp.mp3 ? "MP3" : "AAC") + ", " + clock(samples / SR) + ", " + piecesN + " bagian. Skala trek " + mp.rate + " Hz.",
      read: function (from, len) { return mp ? readMp4(mp, from, len) : Promise.resolve({ l: new Float32Array(len), r: new Float32Array(len) }); },
      release: function () { mp = null; }
    };
  }
  if (window.MRMediaDemux && typeof window.MRMediaDemux.openStreaming === "function") {
    var st = null;
    try {
      st = await window.MRMediaDemux.openStreaming(file, { decodeTo44100: decodeTo44100, resample: resampleChannel });
    } catch (stErr) {
      if (stErr && stErr.noaudio) throw stErr;
      demuxErr = stErr;
    }
    if (st) {
      if (st.samples < SR / 5) throw new Error("Audio terlalu pendek (kurang dari 0,2 detik).");
      var piecesSt = Math.ceil(st.samples / PIECE);
      return {
        name: file.name, file: file, samples: st.samples, pieces: piecesSt, resampled: !!st.resampled,
        note: st.note + " (" + clock(st.samples / SR) + ", " + piecesSt + " bagian).",
        extractPlayableAudio: st.extractPlayableAudio || null,
        read: st.read,
        release: st.release || function () {}
      };
    }
  }
  if (file.size > MAX_FULL) {
    throw new Error("Berkas " + mb(file.size) + " tidak didukung jalur streaming lokal, jadi tidak dimuat utuh. Gunakan MP4/MOV/MKV/WebM/MP3/WAV/AIFF atau ubah ke MP4/MP3. " + (demuxErr && demuxErr.message && demuxErr.message !== "NOMP4" ? demuxErr.message : ""));
  }
  setStatus("Memeriksa durasi sebelum decode seluruh berkas…");
  await preflightDuration(file);
  setStatus("Membaca seluruh berkas (di bawah batas perangkat)…");
  var whole = await decodeTo44100(await file.arrayBuffer());
  var heldL = whole.getChannelData(0).slice();
  var heldR = whole.numberOfChannels > 1 ? whole.getChannelData(1).slice() : heldL.slice();
  if (heldL.length > MAX_HOLD) {
    throw new Error("Setelah decode ini " + clock(heldL.length / SR) + ". Batas berkas non-MP4 pada perangkat ini " + (MAX_HOLD / SR / 60) + " menit. Gunakan MP4/MOV AAC untuk memproses audio panjang per bagian.");
  }
  if (heldL.length < SR / 5) throw new Error("Audio terlalu pendek.");
  var n = heldL.length, piecesN2 = Math.ceil(n / PIECE);
  return {
    name: file.name, file: file, samples: n, pieces: piecesN2, resampled: !!whole._resampled,
    note: "Audio non-MP4 di-decode utuh (" + clock(n / SR) + ", " + piecesN2 + " bagian).",
    peekWaveformPcm: function () { return heldL; },
    read: function (from, len) { return Promise.resolve(takeHeld(heldL ? { l: heldL, r: heldR } : null, from, len)); },
    release: function () { heldL = null; heldR = null; }
  };
}

function spanFor(model, outStart, outLen, total) {
  if (model.kind === "mdx") {
    var cfg = model.cfg;
    var i0 = Math.floor(outStart / cfg.GEN);
    var i1 = Math.ceil((outStart + outLen) / cfg.GEN) - 1;
    if (i1 < i0) i1 = i0;
    return { bufStart: i0 * cfg.GEN - cfg.TR, bufEnd: i1 * cfg.GEN - cfg.TR + cfg.CH };
  }
  var N = 4096, hop = 1024;
  var bufStart = outStart - N;
  if (bufStart < 0) bufStart = 0;
  bufStart = Math.floor(bufStart / hop) * hop;
  var bufEnd = Math.min(total, outStart + outLen + N);
  if (bufEnd < bufStart + N) bufEnd = Math.min(total, bufStart + N);
  return { bufStart: bufStart, bufEnd: bufEnd };
}

function wavHeader(samples, sr) {
  var dataBytes = samples * 4;
  if (!Number.isSafeInteger(dataBytes) || dataBytes > 0xffffffff - 36) {
    throw new Error("Hasil WAV melewati batas ukuran RIFF 4 GB. Pilih panjang pecahan yang lebih kecil atau ekspor dalam format terkompresi.");
  }
  var buf = new ArrayBuffer(44);
  var v = new DataView(buf);
  function w(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
  w(0, "RIFF"); v.setUint32(4, 36 + dataBytes, true); w(8, "WAVE");
  w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, dataBytes, true);
  return buf;
}
var peakStats = { peak: 0, clipped: 0, samples: 0 };
function resetPeakStats() { peakStats = { peak: 0, clipped: 0, samples: 0 }; }
function mergePeakStats(pk) {
  if (!pk) return;
  if (pk.peak > peakStats.peak) peakStats.peak = pk.peak;
  peakStats.clipped += pk.clipped | 0;
  peakStats.samples += pk.samples | 0;
}
function writeStereo(dst, dstSample, l, r) {
  var n = Math.min(l.length, r.length, (dst.length / 2) - dstSample);
  peakStats.samples += n > 0 ? n : 0;
  for (var i = 0; i < n; i++) {
    var a = l[i], b = r[i];
    /* Diagnostik saja: puncak diukur sebelum pemotongan PCM; nilai sampel tidak diubah. */
    var pa = a < 0 ? -a : a, pb = b < 0 ? -b : b;
    if (pa > peakStats.peak) peakStats.peak = pa;
    if (pb > peakStats.peak) peakStats.peak = pb;
    if (pa > 1) peakStats.clipped++;
    if (pb > 1) peakStats.clipped++;
    if (a > 1) a = 1; else if (a < -1) a = -1;
    if (b > 1) b = 1; else if (b < -1) b = -1;
    var o = (dstSample + i) * 2;
    dst[o] = a < 0 ? a * 0x8000 : a * 0x7fff;
    dst[o + 1] = b < 0 ? b * 0x8000 : b * 0x7fff;
  }
  return n;
}
function wavBlob(i16, samples) {
  return new Blob([wavHeader(samples, SR), i16], { type: "audio/wav" });
}
async function sha256(buf) {
  if (!self.crypto || !self.crypto.subtle || typeof self.crypto.subtle.digest !== "function") {
    throw new Error("Verifikasi integritas model memerlukan koneksi aman (HTTPS atau localhost). Buka MusicRemover melalui HTTPS untuk melanjutkan.");
  }
  var d = await self.crypto.subtle.digest("SHA-256", buf);
  var u = new Uint8Array(d), s = "";
  for (var i = 0; i < u.length; i++) s += u[i].toString(16).padStart(2, "0");
  return s;
}
/* v10.17.1: model yang baru diunduh dan lolos validasi SEKARANG disimpan ke Cache Storage.
   Sebelumnya fetchPart hanya MEMBACA cache dan tidak pernah menulisnya, sehingga setiap
   "Siapkan model" / "Proses semua" mengunduh ulang model dari Hugging Face. Penulisan dilakukan
   setelah SHA-256 cocok dan sebelum buffer dikirim ke Worker (satu per satu, ditunggu selesai),
   dengan Response langsung dari ArrayBuffer tanpa salinan Blob di heap halaman. Bila gagal
   (kuota/mode privat), proses tetap lanjut dan pengguna diberi tahu. Byte model tidak diubah. */
async function saveModelToCache(part, buf) {
  if (!self.caches) return { ok: false, why: "Cache Storage tidak tersedia di browser ini" };
  try {
    if (navigator.storage && navigator.storage.persist) {
      try { await navigator.storage.persist(); } catch (persistError) {}
    }
    var box = await caches.open(MODEL_CACHE_NAME);
    await box.put(part.url, new Response(buf, {
      status: 200,
      headers: { "Content-Type": "application/octet-stream", "Content-Length": String(buf.byteLength) }
    }));
    var stored = await box.match(part.url);
    if (!stored) throw new Error("entri cache tidak ditemukan setelah ditulis");
    return { ok: true };
  } catch (putError) {
    try { var bad = await caches.open(MODEL_CACHE_NAME); await bad.delete(part.url); } catch (e) {}
    return { ok: false, why: (putError && putError.message) || String(putError) };
  }
}
async function fetchPart(part, signal) {
  if (window.MRModelFetcher && typeof window.MRModelFetcher.fetchPart === "function") {
    return window.MRModelFetcher.fetchPart(part, signal, {
      cacheName: MODEL_CACHE_NAME,
      setStatus: setStatus,
      setBar: setBar,
      appendWarn: appendWarn
    });
  }
  throw new Error("Modul MRModelFetcher belum dimuat. Muat ulang halaman.");
}

async function blobOf(rec) {
  if (rec.blob) return rec.blob;
  if (rec.handle) return await rec.handle.getFile();
  if (rec.dbKey) {
    var stored = await fallbackDbRequest("readonly", "get", rec.dbKey);
    if (stored instanceof Blob) return stored;
    throw new Error("Hasil vokal bagian " + rec.n + " tidak ditemukan di IndexedDB.");
  }
  throw new Error("Hasil vokal bagian " + rec.n + " tidak ada lagi di penyimpanan.");
}
async function storePiece(rec, blob) {
  rec.bytes = blob.size;
  rec.opfs = false; rec.storage = ""; rec.blob = null; rec.handle = null; rec.dbKey = null;
  try {
    var root = await navigator.storage.getDirectory();
    var dir = await root.getDirectoryHandle("musicremover-v1", { create: true });
    var opfsName = "vokal-" + pad2(rec.n) + ".wav";
    var fh = await dir.getFileHandle(opfsName, { create: true });
    var w = await fh.createWritable();
    await w.write(blob);
    await w.close();
    rec.handle = fh; rec.opfs = true; rec.opfsName = opfsName; rec.storage = "OPFS";
    return;
  } catch (opfsError) {
    try {
      rec.dbKey = "vokal-" + pad2(rec.n) + ".wav";
      await fallbackDbRequest("readwrite", "put", rec.dbKey, blob);
      rec.storage = "IndexedDB";
      return;
    } catch (dbError) {
      rec.dbKey = null;
      var held = pieces.reduce(function (sum, x) { return sum + (x.blob ? x.blob.size : 0); }, 0);
      if (held + blob.size > MEMORY_FALLBACK_LIMIT) {
        throw new Error("OPFS dan IndexedDB tidak tersedia. Penyimpanan sementara di memori akan melewati batas aman "
          + mb(MEMORY_FALLBACK_LIMIT) + ". Proses dihentikan agar tab tidak kehabisan memori.");
      }
      rec.blob = blob; rec.storage = "Memori";
      appendWarn("Penyimpanan persisten tidak tersedia. Hasil sementara disimpan di memori (maksimum " + mb(MEMORY_FALLBACK_LIMIT) + "). Jangan refresh halaman.");
    }
  }
}
/* Penulisan bertahap: tiap jendela 15 detik langsung ditulis ke OPFS, sehingga mode Tanpa pecah
   tidak lagi menahan seluruh PCM 16-bit + salinan Blob sekaligus. Bila OPFS tidak tersedia,
   jendela dikumpulkan lalu disimpan lewat jalur lama (IndexedDB / memori). Byte WAV identik. */
async function beginPiece(n, len) {
  var hdr = wavHeader(len, SR);
  var sink = { n: n, len: len, w: null, fh: null, opfsName: "", parts: null, written: 0 };
  var w = null;
  try {
    var root = await navigator.storage.getDirectory();
    var dir = await root.getDirectoryHandle("musicremover-v1", { create: true });
    var opfsName = "vokal-" + pad2(n) + ".wav";
    var fh = await dir.getFileHandle(opfsName, { create: true });
    w = await fh.createWritable();
    await w.write(hdr);
    sink.w = w; sink.fh = fh; sink.opfsName = opfsName;
  } catch (e) {
    if (w) { try { await w.abort(); } catch (e2) {} }
    sink.w = null; sink.fh = null; sink.opfsName = ""; sink.parts = [hdr];
  }
  return sink;
}
async function sinkWrite(sink, i16) {
  if (sink.w) await sink.w.write(i16);
  else sink.parts.push(i16);
  sink.written += i16.length >> 1;
}
async function abortSink(sink) {
  if (!sink) return;
  if (sink.w) { try { await sink.w.abort(); } catch (e) {} sink.w = null; }
  sink.parts = null;
  if (activeSink === sink) activeSink = null;
}
async function finishPiece(sink, rec) {
  if (sink.written !== sink.len) throw new Error("Jumlah sampel bagian " + sink.n + " tidak cocok (" + sink.written + " dari " + sink.len + ").");
  if (sink.w) {
    await sink.w.close();
    sink.w = null;
    rec.bytes = 44 + sink.len * 4;
    rec.opfs = true; rec.opfsName = sink.opfsName || ("vokal-" + pad2(sink.n) + ".wav"); rec.storage = "OPFS"; rec.blob = null; rec.handle = sink.fh; rec.dbKey = null;
  } else {
    var blob = new Blob(sink.parts, { type: "audio/wav" });
    sink.parts = null;
    await storePiece(rec, blob);
  }
  if (activeSink === sink) activeSink = null;
}

/* ---------- Diagnostik runtime ---------- */
/* Rincian waktu (10.19.3). t: {wall, stft, vocal, guide, istft, read, write}, semua dalam ms.
   "lain-lain" = wall dikurangi semua bagian yang diukur: pesan antar-Worker, penyalinan buffer,
   pembuatan spektrum/mask, jeda batch, dan kerja halaman utama. */
function bdParts(t) {
  var inf = (t.vocal || 0) + (t.guide || 0);
  var known = (t.stft || 0) + inf + (t.istft || 0) + (t.read || 0) + (t.write || 0);
  var other = Math.max(0, (t.wall || 0) - known);
  return [["STFT", t.stft || 0], ["inferensi", inf], ["ISTFT", t.istft || 0], ["baca audio", t.read || 0], ["tulis hasil", t.write || 0], ["lain-lain", other]];
}
function bdText(t) {
  var wall = t.wall || 0;
  if (!(wall > 0)) return "";
  var txt = bdParts(t).map(function (p) {
    return p[0] + " " + num(p[1] / 1000, 1) + " dtk (" + num(p[1] / wall * 100, 0) + "%)";
  }).join(" · ");
  if (t.pipe > 0) {
    var inf = (t.vocal || 0) + (t.guide || 0);
    var known = (t.stft || 0) + inf + (t.istft || 0) + (t.read || 0) + (t.write || 0);
    txt += " · PIPELINE: tumpang tindih " + num(Math.max(0, known - wall) / 1000, 1) + " dtk, GPU menunggu " + num((t.gpuIdle || 0) / 1000, 1) + " dtk";
  }
  return txt;
}
function bdAdd(a, b) {
  ["wall", "stft", "vocal", "guide", "istft", "read", "write", "chunks", "reused", "splits", "frames", "gpuIdle", "pipe"].forEach(function (k) { a[k] = (a[k] || 0) + (b[k] || 0); });
  return a;
}
function medianOf(a) {
  var b = a.slice().sort(function (x, y) { return x - y; });
  var m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
var mp3CacheState = "checking";
function checkMp3OfflineCache() {
  if (typeof caches === "undefined" || !caches || typeof caches.match !== "function") {
    mp3CacheState = "unsupported";
    return;
  }
  caches.match("lib/lame.min.js").then(function (hit) {
    var next = hit ? "cached" : "missing";
    if (mp3CacheState !== next) {
      mp3CacheState = next;
      if (typeof paintDiag === "function") paintDiag();
    }
  }).catch(function () {
    mp3CacheState = "error";
  });
}
setTimeout(checkMp3OfflineCache, 1200);
function paintDiag() {
  var el = $("diag");
  if (!el) return;
  var L = [];
  L.push("Music Remover 1.1.0 · ONNX Runtime Web 1.22.0");
  L.push("WebGPU: " + (gpuSupport.state === "ok" ? "tersedia" : (gpuSupport.state === "checking" ? "sedang diperiksa" : "tidak tersedia (" + gpuSupport.reason + ")")) + " · saklar " + (gpuEl.checked ? "nyala" : "mati") + (prepInfo ? " · backend aktif: " + backendLabel(prepInfo) + " · runtime ONNX: " + (prepInfo.ortSource || "?") : " · belum ada sesi aktif"));
  if (gpuSupport.limits && gpuSupport.limits.maxBufferSize) L.push("Batas buffer GPU: " + mb(gpuSupport.limits.maxBufferSize) + " (storage binding " + mb(gpuSupport.limits.maxStorageBufferBindingSize) + ")");
  L.push("Model dipilih: " + currentModel().label);
  L.push("Thread diminta: " + effectiveThreads(currentModel()) + (prepInfo ? " · aktif di runtime: " + prepInfo.envThreads : " · belum ada sesi aktif"));
  L.push("crossOriginIsolated: " + !!self.crossOriginIsolated + " · SharedArrayBuffer: " + (typeof SharedArrayBuffer === "function") + " · logical processor: " + (navigator.hardwareConcurrency || "tidak dilaporkan"));
  L.push("Encoder MP3 lokal (lib/lame.min.js): " + (mp3CacheState === "cached" ? "siap offline (tersimpan di cache)" : (mp3CacheState === "missing" ? "belum di-cache (muat ulang sekali saat online)" : (mp3CacheState === "checking" ? "memeriksa cache…" : "Cache API tidak tersedia"))));
  if (navigator.deviceMemory) L.push("RAM perangkat (dibulatkan browser): ≥ " + navigator.deviceMemory + " GB");
  if (self.performance && performance.memory) L.push("JS heap halaman: " + mb(performance.memory.usedJSHeapSize) + " / batas " + mb(performance.memory.jsHeapSizeLimit));
  if (prepInfo) L.push("Model termuat: " + mb(prepInfo.modelBytes) + " dalam " + num(prepInfo.loadMs / 1000, 1) + " dtk");
  if (prepInfo && (prepInfo.warmMs || prepInfo.warmNote)) L.push("Pemanasan WebGPU: " + (prepInfo.warmMs ? num(prepInfo.warmMs / 1000, 1) + " dtk" : "tidak jalan") + (prepInfo.warmNote ? " · " + prepInfo.warmNote : ""));
  if (prepInfo && prepInfo.dspNote) L.push("Pool Worker DSP: " + prepInfo.dspNote);
  if (lastPeakEst) L.push("Estimasi puncak buffer Worker: " + mb(lastPeakEst) + " (hitungan aplikasi, bukan pengukuran RSS)");
  var groups = {};
  runLog.forEach(function (r) {
    var k = r.model + " · diminta " + r.req + " thread, aktif " + r.act + " · " + (r.gpu || "WASM");
    var g = groups[k] || (groups[k] = { rtf: [], bad: 0, bd: {}, bdN: 0, chunks: 0 });
    if (r.ok === "ok" && r.audioSec > 0) { g.rtf.push(r.wallMs / 1000 / r.audioSec); if (r.bd) { bdAdd(g.bd, r.bd); g.bdN++; g.chunks += r.bd.chunks || 0; } } else g.bad++;
  });
  var keys = Object.keys(groups);
  if (keys.length) {
    L.push("Uji kecepatan sesi ini (RTF < 1 = lebih cepat dari waktu nyata):");
    keys.forEach(function (k) {
      var g = groups[k];
      var avg = g.rtf.length ? g.rtf.reduce(function (a, b) { return a + b; }, 0) / g.rtf.length : null;
      L.push("• " + k + ": " + g.rtf.length + " proses selesai" + (avg == null ? "" : ", rata-rata " + num(avg, 2) + ", median " + num(medianOf(g.rtf), 2)) + (g.bad ? ", " + g.bad + " dihentikan/gagal" : ""));
      if (g.bdN) {
        L.push("   rincian waktu (total " + g.bdN + " proses): " + bdText(g.bd));
        if (g.bd.splits) L.push("   " + g.bd.splits + " split Spleeter dihitung · padding nol " + num((1 - g.bd.frames / (g.bd.splits * 512)) * 100, 1) + "% dari komputasi");
        if (g.chunks) L.push("   " + g.chunks + " chunk dihitung" + (g.bd.reused ? " + " + g.bd.reused + " dipakai ulang dari cache (tidak dihitung dua kali)" : "") + " · rata-rata " + num(g.bd.wall / g.chunks, 0) + " md/chunk (STFT " + num(g.bd.stft / g.chunks, 0) + " · inferensi " + num((g.bd.vocal + g.bd.guide) / g.chunks, 0) + " · ISTFT " + num(g.bd.istft / g.chunks, 0) + ")");
      }
    });
    L.push("Bandingkan hanya jika berkas, model, panjang segmen, dan kondisi perangkat sama; ulangi minimal 5 kali.");
  }
  /* 10.20.3: diagnostik latensi proses pertama & Persistent DSP Worker Pool (gagal tidak boleh merusak laporan lama). */
  try {
    if (window.FirstProc) {
      L.push("");
      FirstProc.report({
        version: "1.0.1",
        browser: navigator.userAgent || null,
        device: (navigator.platform || "platform tidak dilaporkan") + " · " + (navigator.hardwareConcurrency || "?") + " logical processor" + (navigator.deviceMemory ? " · RAM ≥ " + navigator.deviceMemory + " GB" : ""),
        ort: "ONNX Runtime Web 1.22.0" + (prepInfo && prepInfo.ortSource ? " (" + prepInfo.ortSource + ")" : ""),
        model: currentModel().label,
        backend: prepInfo ? backendLabel(prepInfo) : null,
        reqThreads: String(effectiveThreads(currentModel())),
        actThreads: prepInfo ? prepInfo.envThreads : null,
        webgpu: gpuSupport.state === "ok" ? "tersedia, saklar " + (gpuEl.checked ? "nyala" : "mati") : (gpuSupport.state === "checking" ? "sedang diperiksa" : "tidak tersedia (" + gpuSupport.reason + ")"),
        isolated: !!self.crossOriginIsolated,
        pipeline: currentModel().kind === "mdx" ? (uvrPipeEl && uvrPipeEl.checked ? "UVR pipeline nyala, kedalaman " + (uvrDepthEl && uvrDepthEl.value === "2" ? "2" : "3") + " chunk" : "UVR pipeline mati") : (spPipeEl.checked ? "Spleeter pipeline nyala, kedalaman " + (spDepthEl.value === "2" ? "2" : "3") + " jendela" : "Spleeter pipeline mati"),
        modelPrepMs: prepInfo && typeof prepInfo.modelPrepMs === "number" ? prepInfo.modelPrepMs : null,
        warm: prepInfo && (prepInfo.warmMs || prepInfo.warmNote) ? (prepInfo.warmMs ? num(prepInfo.warmMs / 1000, 1) + " dtk" : "tidak jalan") + (prepInfo.warmNote ? " · " + prepInfo.warmNote : "") : null,
        dspPool: dspPool ? dspPool.snapshot() : null
      }, pieceDiag).forEach(function (x) { L.push(x); });
    }
  } catch (fe) { L.push("Diagnostik proses pertama gagal ditulis: " + ((fe && fe.message) || fe)); }
  el.textContent = L.join("\n");
  paintDiagErrors();
  window.VPMobile.storageStatus(navigator, mb).then(function (text) {
    if (text && $("diag") === el && el.textContent.indexOf("Penyimpanan persisten") < 0) el.textContent += "\n" + text;
  }).catch(function () {});
}
$("diagCopy").onclick = async function () {
  var text = $("diag").textContent;
  var bench = $("gpuBenchOut").textContent;
  if (bench.indexOf("Uji banding ") === 0) text += "\n\n" + bench;
  if (sessionErrLog.length) {
    text += "\n\nRiwayat Error Sesi:\n" + sessionErrLog.map(function (it) { return "• [" + it.time + "] " + it.text; }).join("\n");
  }
  var btn = $("diagCopy"), old = btn.textContent;
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("tidak ada clipboard");
    await navigator.clipboard.writeText(text);
    btn.textContent = "Tersalin";
  } catch (e) {
    var r = document.createRange(); r.selectNodeContents($("diag"));
    var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    btn.textContent = "Teks dipilih; salin manual";
  }
  setTimeout(function () { btn.textContent = old; }, 2500);
};
function resumeValid() {
  return !!(resumeInfo && source && !busy && !batchBusy && source.name === resumeInfo.name && source.samples === resumeInfo.samples
    && currentModel().id === resumeInfo.model && threadEl.value === resumeInfo.threads && PIECE === resumeInfo.piece && pieces.length === resumeInfo.next);
}
function updateResumeUi() {
  var b = $("resume");
  if (b) b.hidden = !resumeValid();
  if (typeof syncProcessButtons === "function") syncProcessButtons();
  scheduleUiSync();
}
function peakSummary() {
  if (!peakStats.samples) return "";
  var pk = peakStats.peak;
  var db = pk > 0 ? 20 * Math.log10(pk) : -Infinity;
  var pkText = !isFinite(pk) ? "nilai tak hingga terdeteksi" : (isFinite(db) ? num(db, 2) + " dBFS (amplitudo " + num(pk, 4) + ")" : "senyap");
  return "Puncak vokal sebelum konversi 16-bit: " + pkText + ". "
    + (peakStats.clipped > 0
      ? peakStats.clipped + " sampel melewati ±1,0 dan dipotong saat konversi PCM. Aplikasi tidak menambahkan limiter, normalisasi, atau pengurangan gain."
      : "Tidak ada sampel yang dipotong.");
}

/* ---------- v10.22.4 (Fase 2): Pelacakan Object URL unduhan & cek kuota penyimpanan ---------- */
var activeDownloadUrls = [];
function revokeTrackedDownload(entry) {
  if (!entry || entry.revoked) return;
  entry.revoked = true;
  if (entry.timer) { clearTimeout(entry.timer); entry.timer = 0; }
  try { URL.revokeObjectURL(entry.url); } catch (e) {}
  var idx = activeDownloadUrls.indexOf(entry);
  if (idx >= 0) activeDownloadUrls.splice(idx, 1);
}
function revokeAllDownloadUrls() {
  while (activeDownloadUrls.length) revokeTrackedDownload(activeDownloadUrls[0]);
}
function releaseSourceBuffers(src) {
  if (!src || typeof src !== "object") return;
  try {
    if (typeof src.release === "function") src.release();
    src.read = null; src.file = null;
    src.pcm = null; src.L = null; src.R = null; src.buf = null;
    src.channels = null; src.audioBuffer = null; src.mp = null;
  } catch (e) {}
}
async function checkStorageHeadroom(estimatedBytes, label) {
  try {
    if (!navigator.storage || typeof navigator.storage.estimate !== "function") return true;
    var est = await Promise.race([
      navigator.storage.estimate(),
      new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 2000); })
    ]);
    if (!est || !(est.quota > 0)) return true;
    var used = Math.max(0, est.usage || 0);
    var free = Math.max(0, est.quota - used);
    var need = Math.max(estimatedBytes || 0, 24 * 1024 * 1024);
    var threshold = Math.max(need * 1.5, 40 * 1024 * 1024);
    if (free < threshold || (used / est.quota) > 0.85) {
      appendWarn("Peringatan ruang penyimpanan (" + (label || "proses") + "): sisa kuota sekitar "
        + mb(free) + " (perkiraan kebutuhan ±" + mb(need)
        + "). Jika proses gagal di perangkat mobile, hapus data sementara/hasil lama atau perkecil panjang segmen.");
      return false;
    }
  } catch (e) {}
  return true;
}
var lastExportedAudio = null;
var lastExportedVideo = null;
function canShareExportFile(blob, name) {
  try {
    if (!navigator || typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || typeof File !== "function") return false;
    var f = new File([blob], name, { type: blob.type || "application/octet-stream" });
    return navigator.canShare({ files: [f] });
  } catch (e) { return false; }
}
async function shareExportEntry(entry, statusEl) {
  if (!entry || !entry.blob) return;
  try {
    var f = new File([entry.blob], entry.name, { type: entry.blob.type || "application/octet-stream" });
    await navigator.share({ files: [f], title: entry.name });
  } catch (e) {
    if (e && e.name !== "AbortError" && statusEl) {
      statusEl.textContent = "Gagal membuka menu bagikan: " + (e.message || e);
    }
  }
}
function downloadBlob(blob, name) {
  while (activeDownloadUrls.length >= 4) revokeTrackedDownload(activeDownloadUrls[0]);
  var url = URL.createObjectURL(blob);
  var ttlMs = (blob && blob.size > 50 * 1024 * 1024) ? (3 * 60 * 1000) : (90 * 1000);
  var entry = { url: url, timer: 0, revoked: false };
  activeDownloadUrls.push(entry);
  if (blob && name) {
    var isVid = /\.(mp4|mov|webm)$/i.test(name) || /^video\//i.test(blob.type || "");
    if (isVid) {
      lastExportedVideo = { blob: blob, name: name };
      if ($("vshareLast")) $("vshareLast").hidden = !canShareExportFile(blob, name);
    } else if (/\.(mp3|wav|m4a|aac|zip)$/i.test(name) || /^audio\//i.test(blob.type || "")) {
      lastExportedAudio = { blob: blob, name: name };
      if ($("xshareLast")) $("xshareLast").hidden = !canShareExportFile(blob, name);
    }
  }
  var a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  entry.timer = setTimeout(function () { revokeTrackedDownload(entry); }, ttlMs);
}
var swOpfsStreamReady = false, swOpfsStreamCtrl = null, swOpfsStreamProbe = null;
function probeSwOpfsStream() {
  var sw = navigator.serviceWorker;
  var ctrl = sw && sw.controller ? sw.controller : null;
  if (!ctrl) {
    swOpfsStreamReady = false;
    swOpfsStreamCtrl = null;
    swOpfsStreamProbe = null;
    return Promise.resolve(false);
  }
  if (swOpfsStreamCtrl === ctrl && swOpfsStreamProbe) return swOpfsStreamProbe;
  swOpfsStreamCtrl = ctrl;
  swOpfsStreamReady = false;
  swOpfsStreamProbe = fetch("opfs-stream/__ping__", { cache: "no-store" }).then(function (res) {
    var ok = !!(res && res.headers && res.headers.get("X-MR-OPFS-Stream") === "1");
    if (swOpfsStreamCtrl === ctrl) swOpfsStreamReady = ok;
    return ok;
  }).catch(function () {
    if (swOpfsStreamCtrl === ctrl) swOpfsStreamReady = false;
    return false;
  });
  return swOpfsStreamProbe;
}
if (navigator.serviceWorker) {
  probeSwOpfsStream();
  try { navigator.serviceWorker.addEventListener("controllerchange", function () { probeSwOpfsStream(); }); } catch (e) {}
}
function opfsStreamUrlFor(rec) {
  if (!swOpfsStreamReady || !rec || !rec.opfs) return "";
  var name = rec.opfsName || (rec.n ? ("vokal-" + pad2(rec.n) + ".wav") : "");
  if (!/^vokal-\d{2,4}\.wav$/.test(name)) return "";
  return "opfs-stream/" + name + "?u=" + encodeURIComponent(String(rec.uid || rec.n || 0));
}
function revokeAudioUrl() {
  if (audioUrl && /^blob:/i.test(audioUrl)) {
    try { URL.revokeObjectURL(audioUrl); } catch (e) {}
  }
  audioUrl = "";
}
async function playableBlob(rec) {
  var blob = await blobOf(rec);
  /* Fallback bila Service Worker OPFS streaming belum aktif (mis. mode ?nocoi=1).
     Salin OPFS ke ArrayBuffer untuk ukuran wajar agar <audio> Safari tidak macet. */
  var copyLimit = IS_MOBILE ? (64 * 1024 * 1024) : (128 * 1024 * 1024);
  if (rec && rec.opfs && blob.size > 0 && blob.size <= copyLimit) {
    try {
      var ab = await blob.arrayBuffer();
      return new Blob([ab], { type: "audio/wav" });
    } catch (e) {}
  }
  if (!blob.type) return blob.slice(0, blob.size, "audio/wav");
  return blob;
}
function isPlayGestureErr(e) {
  var n = e && e.name ? String(e.name) : "";
  var m = e && e.message ? String(e.message) : "";
  return n === "AbortError" || n === "NotAllowedError" || /operation was aborted|not allowed|user gesture|autoplay/i.test(m);
}
var playRecToken = 0;
async function playRec(rec) {
  var myToken = ++playRecToken;
  var a = $("player");
  try {
    a.pause();
    /* Jeda media lain agar dekoder audio Safari iOS tidak bertumpuk di RAM. */
    var pv = null, va = $("vviewAudio");
    if (pv && !pv.paused) { try { pv.pause(); } catch (e) {} }
    if (va && !va.paused) { try { va.pause(); } catch (e) {} }
    var streamUrl = opfsStreamUrlFor(rec);
    if (streamUrl) {
      revokeAudioUrl();
      audioUrl = streamUrl;
    } else {
      var blob = await playableBlob(rec);
      if (myToken !== playRecToken) return;
      revokeAudioUrl();
      audioUrl = URL.createObjectURL(blob);
    }
    a.src = audioUrl;
    a.load();
    await a.play();
    if (myToken !== playRecToken) return;
    setErr(null);
  } catch (e) {
    if (myToken !== playRecToken) return;
    if (isPlayGestureErr(e)) {
      setErr(null);
      setStatus("Audio vokal siap di pemutar. Ketuk tombol Play pada pemutar jika browser menahan putar otomatis.");
    } else {
      setErr(e);
    }
  }
}
async function downloadRec(rec, prefix) {
  try { downloadBlob(await blobOf(rec), audioBaseName() + "-bagian-" + pad2(rec.n) + ".wav"); }
  catch (e) { setErr(e); }
}

async function waitIfBatchPaused() {
  while (batchBusy && batchPaused && !batchStop) {
    $("batchStatus").textContent = "Batch dijeda sebelum file berikutnya. Tekan Lanjut batch untuk melanjutkan.";
    await new Promise(function (resolve) { batchPauseResolver = resolve; });
  }
}
var HISTORY_KEY = "musicremover-v1-history";
var HISTORY_MAX = 50, HISTORY_VISIBLE = 10;
var HISTORY_SETTING_KEYS = ["model", "modelLabel", "threads", "piece", "pieceLabel", "pccustom", "xfmt", "vformat", "vkbps", "webgpu", "backend"];
var historyShowAll = false, historyQuotaWarned = false, historyNote = "", HISTORY_EMPTY_TEXT = "";
/* Riwayat lama (≤12 entri, tanpa field settings/elapsedMs) dibaca apa adanya; tidak ada migrasi destruktif. */
function loadHistory() {
  var rows = [];
  try { rows = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch (e) { rows = []; }
  if (!Array.isArray(rows)) return [];
  return rows.filter(function (r) { return r && typeof r === "object"; });
}
function saveHistory(rows) {
  var keep = rows.slice(0, HISTORY_MAX);
  for (;;) {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(keep)); return keep; }
    catch (e) {
      if (!historyQuotaWarned) {
        historyQuotaWarned = true;
        historyNote = "Penyimpanan peramban penuh. Entri riwayat terlama dipangkas agar yang terbaru tetap tersimpan.";
      }
      if (keep.length <= 1) return keep;
      keep = keep.slice(0, Math.max(1, Math.floor(keep.length * 0.8)));
    }
  }
}
function cleanHistorySettings(settings) {
  if (!settings || typeof settings !== "object") return null;
  var out = {}, any = false;
  HISTORY_SETTING_KEYS.forEach(function (k) {
    var v = settings[k];
    if (typeof v === "string" || (typeof v === "number" && isFinite(v))) { out[k] = v; any = true; }
  });
  return any ? out : null;
}
function addHistory(kind, name, bytes, elapsedMs, settings) {
  var rows = loadHistory();
  var entry = { kind: kind, name: name, bytes: bytes || 0, when: new Date().toISOString() };
  if (isFinite(elapsedMs) && elapsedMs >= 0) entry.elapsedMs = Math.round(elapsedMs);
  var clean = cleanHistorySettings(settings);
  if (clean) entry.settings = clean;
  rows.unshift(entry);
  saveHistory(rows);
  paintHistory();
}
function removeHistoryAt(index) {
  var rows = loadHistory();
  if (index < 0 || index >= rows.length) return;
  rows.splice(index, 1);
  historyNote = "";
  saveHistory(rows);
  paintHistory();
}
function clearHistory() {
  /* Hanya kunci riwayat; cache model dan hasil sementara tidak disentuh. */
  try { localStorage.removeItem(HISTORY_KEY); } catch (e) {}
  historyNote = ""; historyShowAll = false;
  paintHistory();
}
function relativeTime(iso, nowMs) {
  var t = new Date(iso).getTime();
  if (!isFinite(t)) return "";
  var diff = Math.max(0, ((isFinite(nowMs) ? nowMs : Date.now()) - t) / 1000);
  if (diff < 60) return "baru saja";
  if (diff < 3600) return Math.floor(diff / 60) + " menit lalu";
  if (diff < 86400) return Math.floor(diff / 3600) + " jam lalu";
  if (diff < 172800) return "kemarin";
  if (diff < 2592000) return Math.floor(diff / 86400) + " hari lalu";
  return new Date(t).toLocaleDateString();
}
function historySettingsText(s) {
  if (!s) return "";
  var parts = [];
  if (s.modelLabel || s.model) parts.push(s.modelLabel || s.model);
  if (s.threads) parts.push(s.threads + " thread");
  if (s.backend) { if (s.backend !== "WASM") parts.push(s.backend); } else if (s.webgpu === "1") parts.push("WebGPU");
  if (s.pieceLabel) parts.push("segmen " + s.pieceLabel);
  if (s.xfmt) parts.push("ekspor " + s.xfmt);
  if (s.vformat) parts.push("video " + String(s.vformat).toUpperCase() + (s.vkbps ? " · AAC " + s.vkbps + " kbps" : ""));
  return parts.join(" · ");
}
function historyCanReuse(s) { return !!(s && (s.model || s.threads || s.piece || s.xfmt)); }
function historyExportText() {
  return JSON.stringify({ app: "MusicRemover", exportedAt: new Date().toISOString(), entries: loadHistory() }, null, 2);
}
function paintHistory() {
  var el = $("historyList");
  if (!el) return;
  /* Teks kosong diambil sekali dari HTML (satu-satunya sumber), sebelum JS mengganti isi elemen. */
  if (!HISTORY_EMPTY_TEXT) HISTORY_EMPTY_TEXT = (el.getAttribute && el.getAttribute("data-empty")) || el.textContent;
  var rows = loadHistory();
  el.replaceChildren();
  var tools = $("historyTools"), more = $("historyMore"), note = $("historyNote");
  if (tools) tools.hidden = !rows.length;
  if (note) note.textContent = historyNote;
  if (!rows.length) { el.textContent = HISTORY_EMPTY_TEXT; return; }
  var limit = historyShowAll ? rows.length : Math.min(rows.length, HISTORY_VISIBLE);
  rows.slice(0, limit).forEach(function (r, i) {
    var row = document.createElement("div"); row.className = "history-row";
    var nameEl = document.createElement("div"); nameEl.className = "history-name"; nameEl.textContent = r.name == null ? "(tanpa nama)" : String(r.name);
    var meta = document.createElement("div"); meta.className = "history-meta";
    var badge = document.createElement("span"); badge.className = "badge"; badge.textContent = r.kind || "Aktivitas";
    meta.appendChild(badge);
    var bytes = Number(r.bytes);
    if (isFinite(bytes) && bytes > 0) { var sz = document.createElement("span"); sz.textContent = mb(bytes); meta.appendChild(sz); }
    if (isFinite(r.elapsedMs) && r.elapsedMs >= 0) { var du = document.createElement("span"); du.textContent = "proses " + elapsedLabel(r.elapsedMs); meta.appendChild(du); }
    var rel = relativeTime(r.when);
    if (rel) { var wh = document.createElement("span"); wh.textContent = rel; wh.title = new Date(r.when).toLocaleString(); meta.appendChild(wh); }
    row.appendChild(nameEl); row.appendChild(meta);
    var st = historySettingsText(r.settings);
    if (st) { var sl = document.createElement("div"); sl.className = "history-settings"; sl.textContent = st; row.appendChild(sl); }
    var actions = document.createElement("div"); actions.className = "track-actions";
    if (historyCanReuse(r.settings)) {
      var use = document.createElement("button"); use.type = "button"; use.className = "ghost"; use.textContent = "Pakai pengaturan ini";
      use.setAttribute("aria-label", "Pakai pengaturan dari " + nameEl.textContent);
      use.onclick = function () { historyNote = applyHistorySettings(r); paintHistory(); };
      actions.appendChild(use);
    }
    var del = document.createElement("button"); del.type = "button"; del.className = "ghost"; del.textContent = "Hapus";
    del.setAttribute("aria-label", "Hapus riwayat " + nameEl.textContent);
    del.onclick = function () { removeHistoryAt(i); };
    actions.appendChild(del); row.appendChild(actions);
    el.appendChild(row);
  });
  if (more) {
    more.hidden = rows.length <= HISTORY_VISIBLE;
    more.textContent = historyShowAll ? "Tampilkan 10 terbaru" : "Tampilkan semua (" + rows.length + ")";
  }
}

function updateBatchUi() {
  var list = $("batchList");
  if (!list) return;
  list.replaceChildren();
  if (!batchQueue.length) {
    var empty = document.createElement("p"); empty.textContent = "Belum ada file dalam antrean."; list.appendChild(empty);
  } else {
    batchQueue.forEach(function (f, i) {
      var row = document.createElement("div"); row.className = "batch-item";
      var name = document.createElement("span"); name.textContent = (i + 1) + ". " + f.name;
      var size = document.createElement("span"); size.textContent = mb(f.size);
      var remove = document.createElement("button"); remove.type = "button"; remove.className = "ghost"; remove.textContent = "Hapus"; remove.disabled = batchBusy;
      remove.setAttribute("aria-label", "Hapus " + f.name + " dari antrean");
      remove.onclick = function (index) { return function () { if (batchBusy) return; batchQueue.splice(index, 1); updateBatchUi(); }; }(i);
      var up = document.createElement("button"); up.type = "button"; up.className = "ghost"; up.textContent = "↑"; up.disabled = batchBusy || i === 0;
      up.setAttribute("aria-label", "Naikkan " + f.name);
      up.onclick = function (index) { return function () { if (batchBusy) return; window.VPConvenience.moveItem(batchQueue, index, index - 1); updateBatchUi(); }; }(i);
      var down = document.createElement("button"); down.type = "button"; down.className = "ghost"; down.textContent = "↓"; down.disabled = batchBusy || i === batchQueue.length - 1;
      down.setAttribute("aria-label", "Turunkan " + f.name);
      down.onclick = function (index) { return function () { if (batchBusy) return; window.VPConvenience.moveItem(batchQueue, index, index + 1); updateBatchUi(); }; }(i);
      row.appendChild(name); row.appendChild(size); row.appendChild(up); row.appendChild(down); row.appendChild(remove); list.appendChild(row);
    });
  }
  $("batchStart").disabled = batchBusy || busy || exportBusy || !batchQueue.length;
  $("batchStop").disabled = !batchBusy;
  $("batchPause").disabled = !batchBusy;
  $("batchPause").textContent = batchPaused ? "Lanjut batch" : "Jeda setelah file ini";
  $("batchClear").disabled = batchBusy || !batchQueue.length;
  $("batchFiles").disabled = batchBusy || busy || exportBusy;
  if (typeof syncBatchEtaTimer === "function") syncBatchEtaTimer();
  scheduleUiSync();
}

async function makeVocalWavBlob() {
  var total = 0, parts = [];
  pieces.forEach(function (p) { total += p.samples; });
  if (!total) throw new Error("Hasil vokal kosong untuk dimasukkan ke ZIP.");
  parts.push(wavHeader(total, SR));
  for (var i = 0; i < pieces.length; i++) {
    var b = await blobOf(pieces[i]);
    parts.push(b.slice(44));
  }
  return new Blob(parts, { type: "audio/wav" });
}
function safeFileBase(name) {
  return (name || "audio").replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, "-").slice(0, 90) || "audio";
}

$("batchFiles").onchange = async function (ev) {
  var added = Array.prototype.slice.call(ev.target.files || []);
  ev.target.value = "";
  if (!added.length || busy || exportBusy || batchBusy) return;
  batchQueue = batchQueue.concat(added);
  updateBatchUi();
  if (!source) {
    setBusy(true); setErr(null); setStatus("Membaca file pertama dari antrean untuk menyiapkan model…");
    try {
      await clearStore();
      source = await openFile(batchQueue[0]);
            $("info").textContent = source.note + " File antrean pertama siap. Model dimuat otomatis saat antrean dimulai (atau tekan Siapkan model lebih dulu).";
      setStatus("File antrean siap. Jalankan antrean; model dimuat otomatis.");
    } catch (e) { source = null; setErr(e); setStatus("File antrean pertama gagal dibaca."); }
    setBusy(false);
  }
  updateBatchUi();
};
$("batchClear").onclick = function () { if (batchBusy) return; batchQueue = []; $("batchStatus").textContent = "Antrean dikosongkan."; updateBatchUi(); };
$("batchPause").onclick = function () {
  if (!batchBusy) return;
  batchPaused = !batchPaused;
  $("batchStatus").textContent = batchPaused ? "Jeda diminta. Batch berhenti setelah file yang sedang berjalan selesai (file itu tidak dihentikan di tengah)." : "Batch dilanjutkan.";
  if (!batchPaused && batchPauseResolver) { var r = batchPauseResolver; batchPauseResolver = null; r(); }
  updateBatchUi();
};
$("batchStop").onclick = function () {
  batchStop = true; batchPaused = false;
  if (batchPauseResolver) { var r = batchPauseResolver; batchPauseResolver = null; r(); }
  $("batchStatus").textContent = "Batch dihentikan setelah file yang sedang berjalan dibatalkan.";
  if (busy) $("stop").click();
  updateBatchUi();
};
function localDateStamp() {
  var d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function batchEtaText() {
  var e = batchEta;
  if (!e) return "";
  var now = performance.now();
  var line = "File " + (e.i + 1) + "/" + e.total + " · berjalan " + elapsedLabel(now - e.startedAt);
  var ms = 0, bytes = 0;
  e.times.forEach(function (t) { if (t.completed && t.size > 0) { ms += t.elapsedMs; bytes += t.size; } });
  if (!bytes) return line + ". Perkiraan sisa muncul setelah file pertama selesai.";
  var rem = 0;
  for (var j = e.i; j < batchQueue.length; j++) rem += ms / bytes * batchQueue[j].size;
  rem = Math.max(0, rem - (e.fileStartedAt ? now - e.fileStartedAt : 0));
  return line + " · perkiraan sisa sekitar " + elapsedLabel(rem) + " (kasar, dari ukuran file).";
}
var batchEtaTimer = 0;
function paintBatchEta() { if (batchBusy && batchEta) $("batchEta").textContent = batchEtaText(); }
function syncBatchEtaTimer() {
  if (batchBusy && !batchEtaTimer) {
    paintBatchEta();
    batchEtaTimer = setInterval(paintBatchEta, 1000);
  } else if (!batchBusy && batchEtaTimer) {
    clearInterval(batchEtaTimer);
    batchEtaTimer = 0;
  }
}
function batchCooldown(ms) {
  return new Promise(function (resolve) {
    if (batchStop || ms <= 0) { resolve(); return; }
    var elapsed = 0, step = 150;
    var t = setInterval(function () {
      elapsed += step;
      if (batchStop || elapsed >= ms) { clearInterval(t); resolve(); }
    }, step);
  });
}
$("batchStart").onclick = async function () {
  if (batchBusy || busy || exportBusy || !batchQueue.length) return;
  batchBusy = true; batchStop = false; batchPaused = false; updateBatchUi();
  clearVideo();
  var batchStartedAt = performance.now();
  var batchFileTimes = [], retried = [];
  batchEta = { i: 0, total: batchQueue.length, startedAt: batchStartedAt, fileStartedAt: 0, times: batchFileTimes };
  $("batchEta").textContent = "";
  $("batchTiming").textContent = "Waktu batch sedang dihitung…";
  var entries = [], entriesBytes = 0, failed = [], batchResults = [];
  setErr(null);
  var estBatchBytes = batchQueue.reduce(function (sum, f) { return sum + (f && f.size ? f.size : 0); }, 0) * 3;
  await checkStorageHeadroom(estBatchBytes, "Batch " + batchQueue.length + " file");
  try {
    for (var i = 0; i < batchQueue.length; i++) {
      batchEta.i = i; batchEta.fileStartedAt = 0;
      await waitIfBatchPaused();
      if (batchStop) break;
      var file = batchQueue[i];
      batchEta.fileStartedAt = performance.now();
      $("batchStatus").textContent = "File " + (i + 1) + "/" + batchQueue.length + ": " + file.name
        + (entries.length ? " · ZIP sementara " + mb(entriesBytes) : "");
      setStatus("Menyiapkan " + file.name + "…"); setBar(null);
      try {
        releaseSourceBuffers(source);
        source = null;
        if (typeof revokeAbOrigUrl === "function") revokeAbOrigUrl();
        if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = ""; }
        $("player").pause(); $("player").removeAttribute("src"); $("player").load();
        await clearStore();
        source = await openFile(file);
        $("info").textContent = source.note;
        modelUsed = currentModel().id;
        lastProcessingSummary = null;
        await $("go").onclick();
        if (lastGpuFailed && !batchStop) {
          /* WebGPU gagal di tengah file: saklar sudah dimatikan otomatis, jadi file ini diulang sekali dengan WASM. */
          $("batchStatus").textContent = "WebGPU gagal pada " + file.name + ". Mengulang file ini dengan WASM…";
          try { await clearStore(); } catch (e) {}
          lastProcessingSummary = null;
          retried.push(file.name);
          await $("go").onclick();
        }
        if (lastProcessingSummary) batchFileTimes.push({ name: file.name, elapsedMs: lastProcessingSummary.elapsedMs, completed: lastProcessingSummary.completed, size: file.size });
        var doneSamples = pieces.reduce(function (sum, p) { return sum + p.samples; }, 0);
        if (!batchStop && doneSamples >= source.samples - SR / 2) {
          var entryPrefix = String(i + 1).padStart(2, "0") + "-" + safeFileBase(file.name);
          var keepWav = isLosslessAudioFile(file);
          var outBlob = null;
          var outExt = keepWav ? "wav" : "mp3";
          if (keepWav) {
            var vocalWavLazy = await makeVocalWavBlob();
            /* Salin isi WAV dari OPFS/IDB ke Blob mandiri sebelum clearStore() menghapus berkas sementara. */
            var vocalWavBuf = await vocalWavLazy.arrayBuffer();
            outBlob = new Blob([vocalWavBuf], { type: "audio/wav" });
            vocalWavBuf = null;
            vocalWavLazy = null;
          } else {
            var batchKbps = (+($("xkbps") && $("xkbps").value) || 192);
            if (KBPS.mp3.indexOf(batchKbps) < 0) batchKbps = 192;
            var batchMp3W = null;
            $("batchStatus").textContent = "Mengencode MP3 (" + batchKbps + " kbps) untuk " + file.name + "…";
            try {
              var expRes = await Exporter.run({
                pieces: pieces.map(function (rec) { return { samples: rec.samples, getBlob: function () { return blobOf(rec); } }; }),
                vocalGain: 1, trimStartSamples: 0, trimEndSamples: 0, fadeInSamples: 0, fadeOutSamples: 0,
                segSec: 0, fmt: "mp3", kbps: batchKbps, sr: SR,
                shouldStop: function () { return batchStop; },
                mp3Worker: function () { if (!batchMp3W) batchMp3W = new Worker("encoder.js?v=" + ASSET_V); return batchMp3W; },
                nameFor: function () { return entryPrefix + "-vokal.mp3"; },
                onProgress: function (k, cnt, fr) {
                  var pct = Math.min(100, Math.max(0, Math.round(fr * 100)));
                  $("batchStatus").textContent = "Encode MP3 " + file.name + " · " + pct + "%";
                },
                onFile: function (blob) { outBlob = blob; }
              });
              if (expRes && expRes.stopped) outBlob = null;
            } finally {
              if (batchMp3W) { try { batchMp3W.terminate(); } catch (eW) {} batchMp3W = null; }
            }
          }
          if (outBlob) {
            entries.push({ name: entryPrefix + "-vokal." + outExt, blob: outBlob });
            entriesBytes += outBlob.size || 0;
            batchResults.push({ name: file.name, idx: i, status: "ok" });
            $("batchStatus").textContent = "Selesai " + file.name + " (" + outExt.toUpperCase() + ") · " + entries.length + "/" + batchQueue.length + " masuk ZIP (sekitar " + mb(entriesBytes) + ").";
          } else if (!batchStop) {
            failed.push(file.name + ": encode hasil gagal.");
            batchResults.push({ name: file.name, idx: i, status: "fail", note: "encode hasil gagal" });
          }
        } else if (!batchStop) { failed.push(file.name + ": pemrosesan tidak selesai."); batchResults.push({ name: file.name, idx: i, status: "fail", note: "pemrosesan tidak selesai" }); }
      } catch (fileError) {
        failed.push(file.name + ": " + (fileError.message || fileError));
        batchResults.push({ name: file.name, idx: i, status: "fail", note: cleanClipText(fileError.message || fileError, 160) });
      } finally {
        /* Bebaskan buffer audio & pecahan sementara segera setelah file selesai agar RAM mobile lega. */
        releaseSourceBuffers(source);
        source = null;
        if ($("info")) $("info").textContent = "Berkas lokal belum dipilih.";
        if (window.VPStudio && typeof window.VPStudio.clearWaveform === "function") window.VPStudio.clearWaveform();
        if (typeof revokeAbOrigUrl === "function") revokeAbOrigUrl();
        try { await clearStore(); } catch (e) {}
      }
      if (batchStop) break;
      if (IS_MOBILE && i + 1 < batchQueue.length) {
        $("batchStatus").textContent = "Jeda pendinginan singkat sebelum file " + (i + 2) + "/" + batchQueue.length + " (ZIP berjalan " + mb(entriesBytes) + ")…";
        await batchCooldown(1200);
      }
    }
    if (entries.length) {
      $("batchStatus").textContent = "Menyusun ZIP " + entries.length + " hasil vokal… menghitung checksum.";
      var zip = await ZipStore.create(entries, {
        shouldAbort: function () { return batchStop; },
        onProgress: function (p) {
          if (!p || !p.totalBytes) return;
          var pct = Math.min(100, Math.round((p.processedBytes / p.totalBytes) * 100));
          $("batchStatus").textContent = "Menyusun ZIP (" + (p.entryIndex + 1) + "/" + p.totalEntries + ", " + pct + "%)… " + mb(p.processedBytes) + " / " + mb(p.totalBytes);
        }
      });
      downloadBlob(zip, "MusicRemover-Batch-" + localDateStamp() + ".zip");
      $("batchStatus").textContent = "Selesai: " + entries.length + " file vokal masuk ZIP (" + mb(zip.size) + ")."
        + (failed.length ? " Gagal: " + failed.join(" | ") : "")
        + (retried.length ? " Diulang dengan WASM karena WebGPU gagal: " + retried.join(", ") + "." : "");
      addHistory("Batch", entries.length + " hasil vokal", zip.size, undefined, processSettingsSummary());
    } else {
      $("batchStatus").textContent = batchStop ? "Batch dihentikan. Tidak ada ZIP lengkap yang dibuat." : "Tidak ada file berhasil diproses. " + failed.join(" | ");
    }
  } catch (batchError) {
    setErr(batchError);
    $("batchStatus").textContent = "Batch gagal: " + (batchError.message || batchError);
  } finally {
    try { await clearStore(); } catch (e) {}
    batchEta = null; $("batchEta").textContent = "";
    var batchElapsedMs = performance.now() - batchStartedAt;
    var batchLines = ["Total waktu batch: " + elapsedLabel(batchElapsedMs)];
    batchFileTimes.forEach(function (item, index) {
      batchLines.push((index + 1) + ". " + item.name + " — " + elapsedLabel(item.elapsedMs) + (item.completed ? " (selesai)" : " (tidak selesai)"));
    });
    $("batchTiming").textContent = batchLines.join("\n");
    $("batchSummary").textContent = window.VPConvenience.summarizeBatch(batchQueue.map(function (q) { return q.name; }), batchResults).text;
    batchBusy = false; batchPaused = false; batchStop = false;
    if (batchPauseResolver) { var resume = batchPauseResolver; batchPauseResolver = null; resume(); }
    setBar(null);
    setBusy(false);
    updateBatchUi();
  }
};

async function importSourceFile(f, sourceLabel, options) {
  options = options || {};
  if (!f || (busy && !options.allowBusy)) return false;
  if (!options.keepVideo) {
    compatPreviewFile = null; compatPreviewDuration = 0;
    updateSourceUi();
  }
  setErr(null); setWarn(""); setBar(null);
  lastProcessingSummary = null;
  $("processTime").textContent = "Menunggu pemrosesan berkas baru.";
  setBusy(true);
  setStatus("Membersihkan hasil berkas sebelumnya…");
  if (!options.keepVideo) clearVideo();
  try { await clearAudioWorkspace(); } catch (clearError) {}
  setStatus("Membaca struktur berkas…");
  try {
    if (!options.keepVideo && isVideoFile(f)) await loadVideo(f);
    source = await openFile(f);
    var noSplit = $("pcsel") && $("pcsel").value === "0";
    var last = source.samples - (source.pieces - 1) * PIECE;
    $("info").textContent = (sourceLabel ? "Sumber: " + sourceLabel + ". " : "") + source.note
      + (noSplit ? " Seluruh hasil disimpan sebagai satu bagian." : " Bagian terakhir " + clock(last / SR) + ".")
      + (source.resampled ? " Audio diubah ke 44.100 Hz." : "");
    if (audioNameAuto && $("xname")) { $("xname").value = sourceDefaultName(f.name); }
    if (typeof syncExportFormatOptions === "function") syncExportFormatOptions();
    if (window.VPStudio && typeof window.VPStudio.setWaveformSource === "function") {
      window.VPStudio.setWaveformSource(f, {
        name: f.name,
        durationSec: source && source.samples ? (source.samples / SR) : 0,
        pcmLeft: source && typeof source.peekWaveformPcm === "function" ? source.peekWaveformPcm() : (source && (source.L || source.left) || null)
      });
    }
    setStatus("Audio siap. Tekan Mulai Pisahkan Vokal.");
    setBusy(false);
    return true;
  } catch (e) {
    source = null;
    if (window.VPStudio && typeof window.VPStudio.clearWaveform === "function") window.VPStudio.clearWaveform();
    $("info").textContent = "Berkas tidak dipakai.";
    setErr(e);
    setStatus("Gagal membaca berkas.");
    setBusy(false);
    return false;
  }
}

/* Hanya ekstensi media yang dikenal yang dibuang. Titik di tengah nama (mis. "Ep 1.5" atau
   "Site.io_Judul.S2--01") tidak boleh dianggap ekstensi dan memotong nama file. */
function stripMediaExt(name) {
  return String(name || "").replace(/\.(mp4|m4v|mov|3gp|3g2|m4a|m4b|mka|mp3|aac|wav|flac|aiff|aif|ogg|oga|opus|webm|mkv|avi|zip)$/i, "");
}
function sourceDefaultName(value) {
  var name = stripMediaExt(String(value || "video").split(/[\/]/).pop());
  name = name.replace(/[\/:*?"<>|\r\n]+/g, "_").replace(/\s+/g, " ").trim().slice(0, 90);
  return (name || "video") + "_vokal";
}

async function prepareLocalVideo(f) {
  if (!f || busy) return;
    updateSourceUi();
  setErr(null); setWarn(""); setBar(null);
  try { await clearAudioWorkspace(); } catch (e) {}
  clearVideo();
  setBusy(true);
  try {
    await loadVideo(f);
    /* Keep the chosen local video loaded for preview/export, while extracting its audio
       internally through the same file reader used by the ordinary audio workflow. */
    var imported = await importSourceFile(f, "perangkat · video lokal", { keepVideo: true, allowBusy: true });
    if (!imported) throw new Error("Audio dari video lokal gagal disiapkan. Periksa trek audio dan format berkas.");
    $("info").textContent += " Video lokal yang sama tetap digunakan untuk preview dan ekspor; tidak ada unduhan ulang.";
    setStatus("Video dan audio siap. Tekan Mulai Pisahkan Vokal.");
  } catch (e) {
    setErr(e);
    setStatus("Gagal menyiapkan audio dari video lokal.");
  } finally {
    setBusy(false);
    updateVideoUi();
  }
}

$("file").onchange = async function (ev) {
  var f = ev.target.files && ev.target.files[0];
  ev.target.value = "";
  if (!f || busy) return;
  if (isVideoFile(f)) await prepareLocalVideo(f);
  else await importSourceFile(f, "perangkat");
};

function updateSourceUi() {
  if ($("file")) $("file").disabled = !!(busy || batchBusy);
  if ($("batchStart")) $("batchStart").disabled = !!(batchBusy || busy || exportBusy || !batchQueue.length);
  if ($("batchFiles")) $("batchFiles").disabled = !!(batchBusy || busy || exportBusy);
  scheduleUiSync();
}

function revokePreviewUrl(url) {
  if (url && /^blob:/i.test(url)) { try { URL.revokeObjectURL(url); } catch (e) {} }
}
function unbindPreviewAudio(video) {
  if (!video) return;
  if (video._vpAudioBindings) {
    Object.keys(video._vpAudioBindings).forEach(function (name) {
      try { video.removeEventListener(name, video._vpAudioBindings[name]); } catch (e) {}
    });
  }
  if (video._vpAudioElement && video._vpAudioMetadataBinding) {
    try { video._vpAudioElement.removeEventListener("loadedmetadata", video._vpAudioMetadataBinding); } catch (e) {}
  }
  video._vpAudioBindings = null;
  video._vpAudioElement = null;
  video._vpAudioMetadataBinding = null;
}


function stopSyncAudio(audio) {
  if (!audio) return;
  try { audio.pause(); } catch (e) {}
  audio.onerror = null;
  audio.removeAttribute("src");
  try { audio.load(); } catch (e) {}
  if (audio._vpPreviewObjectUrl) {
    revokePreviewUrl(audio._vpPreviewObjectUrl);
    audio._vpPreviewObjectUrl = "";
  }
}

function bindPreviewAudio(video, audio, audioOffset) {
  if (!video || !audio) return;
  unbindPreviewAudio(video);
  audioOffset = Math.max(0, Number(audioOffset) || 0);
  audio.muted = !!video.muted;
  audio.volume = video.volume;
  audio.playbackRate = video.playbackRate || 1;
  function sync(force) {
    if (!audio.getAttribute("src") || audio.readyState < 1) return;
    var target = Math.max(0, (video.currentTime || 0) + audioOffset);
    var drift = Math.abs((audio.currentTime || 0) - target);
    if (force || drift > 0.35) { try { audio.currentTime = target; } catch (e) {} }
  }
  function onAudioMetadata() { sync(true); }
  audio.addEventListener("loadedmetadata", onAudioMetadata);
  video._vpAudioElement = audio;
  video._vpAudioMetadataBinding = onAudioMetadata;
  var bindings = {
    play: function () {
      sync(true);
      var p = audio.play();
      if (p && p.catch) p.catch(function () {});
    },
    pause: function () { try { audio.pause(); } catch (e) {} },
    ended: function () { try { audio.pause(); } catch (e) {} },
    seeking: function () { sync(true); },
    timeupdate: function () { sync(false); },
    volumechange: function () { audio.muted = video.muted; audio.volume = video.volume; },
    ratechange: function () { try { audio.playbackRate = video.playbackRate || 1; } catch (e) {} }
  };
  Object.keys(bindings).forEach(function (name) { video.addEventListener(name, bindings[name]); });
  video._vpAudioBindings = bindings;
}

function waitForVideo(video, url, isCurrent, timeoutMs, options) {
  options = options || {};
  return new Promise(function (resolve) {
    var settled = false, timer = 0;
    function hasPlayableVideo() {
      return video.videoWidth > 0 && isFinite(video.duration) && video.duration > 0;
    }
    function cleanup() {
      if (timer) clearTimeout(timer);
      video.removeEventListener("error", onError);
      video.removeEventListener("loadedmetadata", onMeta);
      video.removeEventListener("loadeddata", onLoaded);
      video.removeEventListener("canplay", onLoaded);
    }
    function finish(ok) {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(!!ok && isCurrent());
    }
    function onError() { finish(false); }
    function onMeta() {
      if (hasPlayableVideo()) finish(true);
    }
    function onLoaded() {
      finish(hasPlayableVideo());
    }
    if (!video || !url || !isCurrent()) { resolve(false); return; }
    if (/^https?:/i.test(url) && options.crossOrigin !== false) video.setAttribute("crossorigin", "anonymous");
    else video.removeAttribute("crossorigin");
    video.hidden = false;
    video.addEventListener("error", onError);
    video.addEventListener("loadedmetadata", onMeta);
    video.addEventListener("loadeddata", onLoaded);
    video.addEventListener("canplay", onLoaded);
    video.src = url;
    try { video.load(); } catch (e) { finish(false); return; }
    timer = setTimeout(function () {
      if (settled) return;
      if (isCurrent() && video.readyState >= 1 && hasPlayableVideo()) finish(true);
      else finish(false);
    }, timeoutMs || 15000);
  });
}


function rememberCompatPreview(file, duration) {
  compatPreviewFile = file || null;
  compatPreviewDuration = duration > 0 ? duration : 0;
}

async function playVp9Compat(video, audio, file, isCurrent, urlRefs) {
  if (!window.Vp9Webm || !file || !isCurrent()) return false;
  var built = await Vp9Webm.build(file);
  if (!isCurrent()) return false;
  var vurl = URL.createObjectURL(built.blob);
  var ok = await waitForVideo(video, vurl, isCurrent, 15000);
  if (!isCurrent() || !ok) { revokePreviewUrl(vurl); return false; }
  if (urlRefs) urlRefs.video = vurl;
  if (audio) {
    try {
      var mp = await demux(file);
      if (!isCurrent()) return true;
      var adts = await adtsRange(mp, 0, mp.nF);
      if (!isCurrent()) return true;
      var audioType = mp.mp3 ? "audio/mpeg" : "audio/aac";
      var aurl = URL.createObjectURL(new Blob([adts], { type: audioType }));
      var audioOffset = Math.max(0, mp.skip / mp.rate);
      stopSyncAudio(audio);
      audio._vpPreviewObjectUrl = aurl;
      audio.src = aurl;
      try { audio.load(); } catch (e2) {}
      bindPreviewAudio(video, audio, audioOffset);
      if (!video.paused) { var p = audio.play(); if (p && p.catch) p.catch(function () {}); }
      if (urlRefs) urlRefs.audio = aurl;
    } catch (audioError) {
      if (urlRefs) urlRefs.audioError = String(audioError && audioError.message || audioError);
    }
  }
  return true;
}

async function prepareModel(opt) {
  var allowWhileBusy = !!(opt && opt.allowWhileBusy === true);
  var keepBusy = !!(opt && opt.keepBusy === true);
  if (!source || (busy && !allowWhileBusy)) return;
  var model = currentModel();
  var expectedModelBytes = model.parts.reduce(function (sum, part) { return sum + part.bytes; }, 0);
  var threads = effectiveThreads(model);
  var useGpu = effectiveGpuFlag(model);
  var nextInitKey = threads + "|" + useGpu;
  /* Di mobile, memori linear WASM tidak bisa mengecil. Saat berganti ke model besar (>=50 MB),
     buat Worker baru agar browser melepas total memori WASM sesi model sebelumnya. */
  var reuseWorker = !!(worker && workerInitKey === nextInitKey && !(IS_MOBILE && expectedModelBytes >= 50000000 && loadedKey));
  modelPrepBusy = true;
  lastModelLoadErr = { modelId: "", text: "" };
  if ($("st")) $("st").textContent = pieces.length ? "Menunggu kesiapan model untuk melanjutkan pemrosesan audio…" : "Menunggu kesiapan model sebelum memproses audio…";
  setBusy(true); setErr(null); setWarn("");
  if (!reuseWorker) {
    killWorker();
  } else {
    loadedKey = "";
    prepInfo = null;
    uvrLastChunk = null;
  }
  var pool = getDspPool();
  if (pool) pool.resetSessionStats();
  modelFetchController = new AbortController();
  var prepStartAt = performance.now();
  /* 10.20.3 / 10.21.1: mulai pemanasan Persistent DSP Worker Pool paralel dengan persiapan model
     bila (Spleeter + spPipe) atau (UVR + uvrPipe) dengan WebGPU diminta. */
  var wantEarlyDsp = !!(pool && useGpu === "1" && ((model.kind === "spleeter" && spPipeEl.checked) || (model.kind === "mdx" && uvrPipeEl && uvrPipeEl.checked)));
  var earlyDspPromise = null;
  var dspFailMsg = "";
  if (wantEarlyDsp) {
    earlyDspPromise = pool.warm({ trigger: "early", modelPrepStartAt: prepStartAt }).catch(function (de) {
      dspFailMsg = (de && de.message) || String(de || "Worker DSP gagal disiapkan");
      return { ok: false, error: de };
    });
  }
  try {
    if (!reuseWorker) {
      worker = new Worker("worker.js?v=" + ASSET_V);
      worker.onmessage = onWorkerMessage;
      worker.onerror = function (e) {
        var err = new Error(e.message || "Worker gagal dimuat");
        if (pending) { pending.reject(err); pending = null; }
        else setErr(err);
      };
      var ready = waitOp("inited");
      worker.postMessage({ op: "init", threads: threads, webgpu: useGpu === "1", mobile: IS_MOBILE });
      var info = await ready;
      workerInitKey = nextInitKey;
      if (info.dsp) setStatus("DSP baik. Mengunduh model…");
    } else {
      setStatus("Menggunakan ulang Worker runtime. Mengunduh model…");
    }
    if (IS_MOBILE && expectedModelBytes >= 60000000) setWarn("Model ini membutuhkan alokasi WASM besar. Tutup tab/aplikasi lain sebelum menyiapkan model. Kualitas dan presisi model tidak diubah.");
    if (model.parts.length > 1) {
      /* Muat bagian model secara berurutan (fetch -> transfer -> buat sesi -> bebaskan buffer) agar RAM puncak mobile/iOS turun ~30%. */
      var began = waitOp("loadBegan");
      worker.postMessage({ op: "loadBegin", kind: model.kind, cfg: model.cfg || null });
      await began;
      for (var i = 0; i < model.parts.length; i++) {
        var part = await fetchPart(model.parts[i], modelFetchController.signal);
        setStatus((useGpu === "1" ? "Membuat sesi (WebGPU, cadangan WASM) " : "Membuat sesi WASM ") + (i + 1) + "/" + model.parts.length + "…");
        var partWait = waitOp("partLoaded");
        worker.postMessage({ op: "loadPart", part: part }, [part.buf]);
        part.buf = null;
        await partWait;
      }
      var committed = waitOp("loaded");
      worker.postMessage({ op: "loadCommit" });
      prepInfo = await committed;
    } else {
      var fetched = [];
      for (var j = 0; j < model.parts.length; j++) {
        var singlePart = await fetchPart(model.parts[j], modelFetchController.signal);
        fetched.push(singlePart);
      }
      /* Transfer the already-verified ArrayBuffers directly; avoid a second full model copy. */
      var xfer = fetched.map(function (p) { return p.buf; });
      var loaded = waitOp("loaded");
      worker.postMessage({ op: "load", kind: model.kind, cfg: model.cfg || null, parts: fetched }, xfer);
      setStatus(useGpu === "1" ? "Membuat sesi (WebGPU, cadangan WASM)…" : "Membuat sesi WASM…");
      prepInfo = await loaded;
      fetched.forEach(function (p) { p.buf = null; });
    }
    prepInfo.modelPrepMs = performance.now() - prepStartAt;
    prepInfo.warmMs = 0; prepInfo.warmNote = ""; prepInfo.dspNote = "";
    if ((model.kind === "spleeter" || model.kind === "mdx") && prepInfo.backend === "webgpu") {
      setStatus("Pemanasan WebGPU (sekali per sesi model)…");
      try {
        var warmWait = waitOp("warmed");
        worker.postMessage({ op: "warmSp", splits: model.kind === "spleeter" ? 2 : 0 });
        var wr = await warmWait;
        prepInfo.warmMs = wr.ms || 0; prepInfo.warmNote = wr.note || "";
      } catch (we) {
        if (we && we.cancel) throw we;
        prepInfo.warmNote = "Pemanasan gagal (" + ((we && we.message) || we) + ").";
      }
      var modelAndWarmDoneAt = performance.now();
      if (earlyDspPromise) {
        if (pool.getState() === "creating") setStatus("Menunggu Worker DSP siap…");
        var dspRes = await earlyDspPromise;
        if (stopFlag || (modelFetchController && modelFetchController.signal.aborted)) {
          var ce = new Error("Persiapan model dibatalkan."); ce.cancel = true; throw ce;
        }
        pool.recordModelOverlap(prepStartAt, modelAndWarmDoneAt);
        var snap = pool.snapshot();
        if (dspRes && dspRes.ok && snap.prep && snap.prep.ok) {
          prepInfo.dspNote = snap.prep.readyBeforeModel
            ? "siap sebelum model selesai (tertutup pemuatan model)"
            : "siap (tambahan tunggu " + num((snap.prep.addedWaitMs || 0) / 1000, 2) + " dtk)";
        } else {
          prepInfo.dspNote = "pemanasan gagal (" + (dspFailMsg || "galat tidak diketahui") + "); jalur cadangan dipakai bila perlu";
        }
      }
    } else if (earlyDspPromise) {
      /* WebGPU tidak aktif penuh (jatuh ke WASM): hentikan pool DSP. */
      disposeDspPool("backend-not-webgpu");
      await earlyDspPromise;
    }
    loadedKey = model.id + "|" + threads + "|" + useGpu;
    modelCachedMap[model.id] = true;
    modelPrepBusy = false;
    paintDiag();
    var ask = threads, got = prepInfo.envThreads;
    if ($("modelStageText")) {
      $("modelStageText").textContent = model.label + " siap. Diminta " + ask + " thread, aktif " + got
        + (prepInfo.isolated ? " (terisolasi)" : " (tidak terisolasi)")
        + ". Backend: " + backendLabel(prepInfo) + ". Muat " + num(prepInfo.loadMs / 1000, 1) + " dtk, model " + mb(prepInfo.modelBytes) + "."
        + (prepInfo.warmMs ? " Pemanasan WebGPU " + num(prepInfo.warmMs / 1000, 1) + " dtk." : "")
        + (prepInfo.dspNote ? " Pool DSP: " + prepInfo.dspNote + "." : "");
    }
    setStatus(pieces.length ? "Model siap. Siap melanjutkan atau mengulang pemrosesan audio." : "Audio siap. Tekan Mulai Pisahkan Vokal.");
    if (ask > 1 && got < ask) {
      var reason = (!self.crossOriginIsolated || typeof SharedArrayBuffer !== "function")
        ? "Browser/halaman belum menyediakan SharedArrayBuffer, sehingga WASM memakai 1 thread aktif."
        : "Runtime membatasi jumlah thread aktif pada sesi ini.";
      setWarn("Kamu memilih " + ask + " threads; yang aktif saat ini " + got + ". " + reason + " Pilihan " + ask + " tetap tersimpan; kualitas model tidak diturunkan.");
    } else if (ask > 1 && (navigator.hardwareConcurrency || 1) < ask) {
      setWarn("Thread " + ask + " dipilih meski perangkat melaporkan hanya " + (navigator.hardwareConcurrency || 1) + " logical processor. Kecepatan bisa tidak meningkat; kualitas model tetap sama.");
    }
    if (useGpu === "1" && prepInfo.backend !== "webgpu") {
      appendWarn("WebGPU diminta tetapi tidak dipakai penuh (" + backendLabel(prepInfo) + ")." + (prepInfo.gpuNote ? " " + prepInfo.gpuNote : "") + " Kualitas model tidak berubah.");
    }
    if (dspFailMsg && (model.kind === "spleeter" || model.kind === "mdx") && prepInfo.backend === "webgpu") {
      appendWarn("Pemanasan Worker DSP gagal (" + dspFailMsg + "). Sesi model ONNX tetap siap; jalur cadangan akan dipakai bila pool DSP tidak tersedia.");
    }
    setBar(null);
  } catch (e) {
    modelPrepBusy = false;
    killWorker();
    if (e && (e.name === "AbortError" || e.cancel || modelFetchController && modelFetchController.signal.aborted)) {
      setErr(new Error("Persiapan model dibatalkan. Tidak ada model yang belum tervalidasi yang dimuat."));
      if ($("modelStageText")) $("modelStageText").textContent = "Persiapan model dibatalkan.";
      setStatus("Pemrosesan dihentikan saat menyiapkan model.");
    } else {
      lastModelLoadErr = { modelId: model.id, text: friendlyModelError(e, model) };
      setErr(e);
      setStatus("Pemrosesan tertunda karena model gagal dimuat.");
    }
  } finally {
    modelPrepBusy = false;
    modelFetchController = null;
  }
  if (!keepBusy) setBusy(false);
}
$("prep").onclick = prepareModel;

$("drop").onclick = function () {
  if (busy) return;
  killWorker();
  setStatus("Model dilepas. Pecahan yang sudah jadi tidak dihapus.");
  setBusy(false);
};

/* Hard cancel: sinyal cancel lunak dikirim dulu (berhenti di batas chunk). Jika Worker belum menjawab
   dalam batas cancelWatchdogMs() (mis. satu session.run yang panjang), Worker di-terminate. Model dan
   pengaturan yang dipilih tidak diubah; sesi dibuat ulang dari cache browser saat proses dilanjutkan. */
function hardCancelNow() {
  var target = hardCancelTarget;
  hardCancelTimer = 0; hardCancelTarget = null;
  if (!target || pending !== target || !worker) return;
  var e = new Error("Dihentikan paksa karena Worker tidak merespons setelah batas waktu.");
  e.cancel = true;
  killWorker();
  disposeDspPool("hard-cancel");
  setStatus("Dihentikan paksa. Worker dibersihkan; pecahan yang sudah selesai tetap tersimpan.");
  paintDiag();
  target.reject(e);
}
$("stop").onclick = function () {
  stopFlag = true;
  setStatus("Menghentikan proses setelah bagian yang sedang berjalan selesai…");
  if (modelFetchController) { try { modelFetchController.abort(); } catch (e) {} }
  try { if (worker) worker.postMessage({ op: "cancel" }); } catch (e) {}
  if (dspPool && dspPool.getState() === "creating") {
    disposeDspPool("stop-creating");
  }
  if (worker && pending && (pending.op === "result" || pending.op === "inferred" || pending.op === "inferredMdx" || pending.op === "loaded" || pending.op === "inited" || pending.op === "warmed")) {
    if (hardCancelTimer) clearTimeout(hardCancelTimer);
    hardCancelTarget = pending;
    var wdMs = cancelWatchdogMs(currentModel(), prepInfo && prepInfo.backend, pending.op);
    hardCancelTimer = setTimeout(hardCancelNow, wdMs);
  }
};

async function checkStorageCapacity(samples) {
  var required = samples * 4;
  var note = "Perkiraan ruang satu hasil WAV vokal: " + mb(required) + ".";
  try {
    if (navigator.storage && navigator.storage.persist) {
      var persisted = await navigator.storage.persist();
      if (persisted) note += " Izin penyimpanan persisten diberikan.";
    }
  } catch (e) {}
  try {
    if (navigator.storage && navigator.storage.estimate) {
      var est = await navigator.storage.estimate();
      if (isFinite(est.quota) && isFinite(est.usage)) {
        var free = Math.max(0, est.quota - est.usage);
        note += " Ruang origin tersedia sekitar " + mb(free) + ".";
        if (free < required * 1.1) note += " Ruang terlapor lebih kecil dari kebutuhan; proses dapat berhenti bila browser kehabisan kuota. Ekspor hasil setelah tiap bagian selesai dan jangan menutup tab.";
      }
    }
  } catch (e) {}
  return note;
}

/* ---------- Pipeline DSP-GPU (10.20.3, Persistent DSP Worker Pool + Early Initialization; hasil audio identik dengan 10.20.2): hanya Spleeter + WebGPU, saklar nyala bawaan ---------- */
/* o: { p, nPiece, start, len, SUBm, total, model, sink, times, runId }. Hasil: "ok" | "stop" | "unavailable". */
async function runSpleeterPiecePipelined(o) {
  var pool = getDspPool();
  if (!pool) return "unavailable";
  /* 10.20.3 (diagnostik): T0 = titik awal tunggal pemrosesan bagian (PIECE) ini. Semua offset diukur dari T0. */
  var T0 = performance.now();
  var FP = window.FirstProc || null;
  var rec = FP ? FP.newRecord(o.runId, o.p, o.len, Math.ceil(o.len / o.SUBm)) : null;
  function dw(s) { return rec ? FP.win(rec, s) : {}; }
  function off() { return performance.now() - T0; }
  function nn(x) { return typeof x === "number" && isFinite(x) && x >= 0 ? x : null; }

  var slot = null;
  try {
    slot = await pool.acquire({ trigger: "lazy" });
  } catch (e) {
    if (e && e.cancel && (stopFlag || batchStop)) return "stop";
    return "unavailable";
  }
  var A = slot.A, B = slot.B;
  if (rec) {
    rec.reused = !!slot.reused;
    rec.acquireMs = slot.acquireMs;
    rec.createMs = slot.reused ? 0 : (slot.prep && typeof slot.prep.createMs === "number" ? slot.prep.createMs : null);
    rec.poolPrep = slot.prep || null;
    if (slot.prep) {
      rec.ping.A = slot.prep.pingA ? Object.assign({}, slot.prep.pingA) : null;
      rec.ping.B = slot.prep.pingB ? Object.assign({}, slot.prep.pingB) : null;
    }
  }
  var times = o.times, subCount = Math.ceil(o.len / o.SUBm), lastInferEnd = 0;
  var modelBytes = (prepInfo && prepInfo.modelBytes) || 0, meta = {};
  times.pipe = 1;
  var pipeDepth = spDepthEl.value === "2" ? 2 : 3;
  var finishedOk = false, pieceErrored = false;
  try {
    var r = await SpPipeline.run({
      subCount: subCount,
      depth: pipeDepth,
      beforeWindow: function () { return waitIfBatchPaused(); },
      shouldStop: function () { return !!(stopFlag || batchStop); },
      launchStft: function (s) {
        var ss = o.start + s * o.SUBm, sl = Math.min(o.SUBm, o.start + o.len - ss);
        var w = meta[s] = { ss: ss, sl: sl, span: spanFor(o.model, ss, sl, o.total) };
        var wd = dw(s);
        wd.stftLaunch = off();
        return (async function () {
          var tRead = performance.now();
          var pcm = await source.read(w.span.bufStart, w.span.bufEnd - w.span.bufStart);
          times.read += performance.now() - tRead;
          if (stopFlag || batchStop) return null;
          wd.stftSend = off();
          var sendE = FP ? FP.epochNow() : null;
          var rep = await A.call({ op: "stft", l: pcm.l, r: pcm.r }, [pcm.l.buffer, pcm.r.buffer]);
          wd.stftReply = off();
          wd.stftMs = rep.stftMs; wd.splits = rep.splits;
          var arrE = FP ? FP.epochNow() : null;
          wd.stftOut = nn(rep.wIn != null && sendE != null ? rep.wIn - sendE : null);
          wd.stftBack = nn(rep.wOut != null && arrE != null ? arrE - rep.wOut : null);
          return rep;
        })();
      },
      infer: async function (s, a) {
        setStatus("Bagian " + (o.p + 1) + "/" + o.nPiece + " · jendela " + (s + 1) + "/" + subCount + " (pipeline) · " + clock(meta[s].ss / SR));
        setBar((o.p + s / subCount) / o.nPiece);
        times.stft += a.stftMs; times.splits += a.splits; times.frames += a.frames;
        /* Perkiraan: jendela hidup bersamaan sebanyak kedalaman pipeline (spektrum 4 bidang + magnitudo + dua keluaran model). */
        var est = modelBytes + pipeDepth * (a.lRe.byteLength * 4 + a.mag.byteLength * 2);
        if (est > lastPeakEst) lastPeakEst = est;
        var t = performance.now();
        if (lastInferEnd) times.gpuIdle += t - lastInferEnd;
        var wait = waitOp("inferred");
        var wdi = dw(s);
        wdi.inferStart = off();
        worker.postMessage({ op: "inferSp", piece: o.p, mag: a.mag, splits: a.splits }, [a.mag.buffer]);
        var inf;
        try { inf = await wait; }
        catch (e) { if (e.cancel || stopFlag) return null; throw e; }
        lastInferEnd = performance.now();
        wdi.inferEnd = off(); wdi.vocalMs = inf.vocalMs; wdi.guideMs = inf.guideMs;
        a.mag = null;
        times.vocal += inf.vocalMs; times.guide += inf.guideMs;
        return inf;
      },
      istft: function (s, a, inf) {
        var w = meta[s];
        var src0 = w.ss - w.span.bufStart;
        var wdt = dw(s);
        wdt.istftLaunch = off();
        var sendE = FP ? FP.epochNow() : null;
        var msg = {
          op: "istft", frames: a.frames, splits: a.splits, bins: a.bins, n: a.n,
          lRe: a.lRe, lIm: a.lIm, rRe: a.rRe, rIm: a.rIm,
          packI16: src0 >= 0, sliceStart: src0, sliceLen: w.sl
        };
        var xfer = [a.lRe.buffer, a.lIm.buffer, a.rRe.buffer, a.rIm.buffer];
        if (inf.mask) { msg.mask = inf.mask; xfer.push(inf.mask.buffer); }
        else { msg.v = inf.v; msg.g = inf.g; xfer.push(inf.v.buffer, inf.g.buffer); }
        return B.call(msg, xfer).then(function (jr) {
          wdt.istftReply = off(); wdt.istftMs = jr.istftMs;
          var arrE = FP ? FP.epochNow() : null;
          wdt.istftOut = nn(jr.wIn != null && sendE != null ? jr.wIn - sendE : null);
          wdt.istftBack = nn(jr.wOut != null && arrE != null ? arrE - jr.wOut : null);
          return jr;
        });
      },
      write: async function (s, jr) {
        var w = meta[s]; delete meta[s];
        times.istft += jr.istftMs;
        var tWrite = performance.now();
        var wrote = 0;
        if (jr.i16) {
          if (jr.wrote <= 0) throw new Error("Jendela Spleeter tidak menutup bagian ini.");
          mergePeakStats(jr);
          wrote = jr.wrote;
          await sinkWrite(o.sink, jr.i16);
          jr.i16 = null;
        } else {
          var src0 = w.ss - w.span.bufStart;
          var n = Math.min(w.sl, jr.l.length - src0, jr.r.length - src0);
          if (src0 < 0 || n <= 0) throw new Error("Jendela Spleeter tidak menutup bagian ini (awal " + src0 + ").");
          var outL = new Float32Array(w.sl), outR = new Float32Array(w.sl);
          outL.set(jr.l.subarray(src0, src0 + n));
          outR.set(jr.r.subarray(src0, src0 + n));
          var i16s = new Int16Array(w.sl * 2);
          wrote = writeStereo(i16s, 0, outL, outR);
          await sinkWrite(o.sink, i16s);
          i16s = null;
        }
        times.write += performance.now() - tWrite;
        if (wrote < w.sl - 2048) setWarn("Bagian " + (o.p + 1) + " jendela " + (s + 1) + " hanya menulis " + wrote + " dari " + w.sl + " sampel.");
        dw(s).writeEnd = off();
      }
    });
    finishedOk = !!r.finished;
    if (rec) { rec.totalMs = off(); rec.ok = finishedOk; }
    return finishedOk ? "ok" : "stop";
  } catch (e) {
    if (e && e.cancel && (stopFlag || batchStop)) {
      if (rec) { rec.totalMs = off(); rec.ok = false; }
      return "stop";
    }
    pieceErrored = true;
    if (rec) { rec.totalMs = off(); rec.ok = false; }
    throw e;
  } finally {
    if (pieceErrored) {
      pool.release(slot, { error: true, terminate: true, reason: "piece-error" });
    } else if (!finishedOk) {
      /* Stop: bila masih ada RPC DSP in-flight, terminate kedua Worker agar tidak ada Promise menggantung atau state tak menentu. */
      if (pool.pendingCount() > 0 || pool.getState() !== "busy") {
        pool.release(slot, { terminate: true, reason: "stop-inflight" });
      } else {
        pool.release(slot);
      }
    } else {
      /* Selesai normal: pertahankan kedua Worker di pool untuk PIECE dan file audio berikutnya. */
      pool.release(slot);
    }
    if (rec) {
      rec.poolStats = pool.snapshot();
      pieceDiag.push(rec);
      if (pieceDiag.length > 24) pieceDiag.splice(1, 1);
    }
  }
}

/* ---------- Pipeline DSP-GPU UVR / MDX-Net (10.22.0): Persistent DSP Worker Pool A/B + Buffer Paralel 2/3 Chunk ----------
   Chunk i+1 STFT (Worker A) ∥ Chunk i inferensi WebGPU (worker.js inferMdx) ∥ Chunk i-1 ISTFT (Worker B).
   Rumus DSP (mdxEnvelope, mdxStft, mdxIstft) dan kualitas FP32 identik bit-demi-bit dengan runMdxRange. */
async function runUvrPiecePipelined(o) {
  var pool = getDspPool();
  if (!pool) return "unavailable";
  var cfg = o.model && o.model.cfg;
  if (!cfg) return "unavailable";
  var T0 = performance.now();
  var FP = window.FirstProc || null;
  var i0 = Math.floor(o.start / cfg.GEN);
  var i1 = Math.ceil((o.start + o.len) / cfg.GEN) - 1;
  if (i1 < i0) i1 = i0;
  var totalChunks = i1 - i0 + 1;
  var uvrPipeDepth = (uvrDepthEl && uvrDepthEl.value === "2") ? 2 : 3;
  var rec = FP ? FP.newRecord(o.runId, o.p, o.len, totalChunks) : null;
  function dw(s) { return rec ? FP.win(rec, s) : {}; }
  function off() { return performance.now() - T0; }
  function nn(x) { return typeof x === "number" && isFinite(x) && x >= 0 ? x : null; }

  var slot = null;
  try {
    slot = await pool.acquire({ trigger: "lazy" });
  } catch (e) {
    if (e && e.cancel && (stopFlag || batchStop)) return "stop";
    return "unavailable";
  }
  var A = slot.A, B = slot.B;
  if (rec) {
    rec.reused = !!slot.reused;
    rec.acquireMs = slot.acquireMs;
    rec.createMs = slot.reused ? 0 : (slot.prep && typeof slot.prep.createMs === "number" ? slot.prep.createMs : null);
    rec.poolPrep = slot.prep || null;
    if (slot.prep) {
      rec.ping.A = slot.prep.pingA ? Object.assign({}, slot.prep.pingA) : null;
      rec.ping.B = slot.prep.pingB ? Object.assign({}, slot.prep.pingB) : null;
    }
  }
  var times = o.times, lastInferEnd = 0, lastUvrVocalMs = 0;
  var modelBytes = (prepInfo && prepInfo.modelBytes) || 0;
  times.pipe = 1;
  var finishedOk = false, pieceErrored = false;

  async function writeChunkSlice(chunkIdx, segL, segR) {
    var segAbs = chunkIdx * cfg.GEN;
    var abs0 = Math.max(segAbs, o.start);
    var abs1 = Math.min(segAbs + segL.length, o.start + o.len);
    if (abs1 <= abs0) return;
    var from = abs0 - segAbs;
    var n = abs1 - abs0;
    var tWrite = performance.now();
    var i16s = new Int16Array(n * 2);
    writeStereo(i16s, 0, segL.subarray(from, from + n), segR.subarray(from, from + n));
    await sinkWrite(o.sink, i16s);
    i16s = null;
    times.write += performance.now() - tWrite;
  }

  try {
    var startIdx = i0;
    if (o.runId && uvrLastChunk && uvrLastChunk.runId === o.runId && uvrLastChunk.idx === i0) {
      await writeChunkSlice(i0, uvrLastChunk.l, uvrLastChunk.r);
      times.reused++;
      startIdx = i0 + 1;
    }
    var runCount = i1 - startIdx + 1;
    if (runCount > 0) {
      var r = await SpPipeline.run({
        subCount: runCount,
        depth: uvrPipeDepth,
        beforeWindow: function () { return waitIfBatchPaused(); },
        shouldStop: function () { return !!(stopFlag || batchStop); },
        launchStft: function (s) {
          var ci = startIdx + s;
          var wd = dw(s);
          wd.stftLaunch = off();
          return (async function () {
            var absStart = ci * cfg.GEN - cfg.TR;
            var readStart = Math.max(0, absStart);
            var readEnd = Math.min(o.total, absStart + cfg.CH);
            var xL = new Float32Array(cfg.CH);
            var xR = new Float32Array(cfg.CH);
            if (readEnd > readStart) {
              var tRead = performance.now();
              var pcm = await source.read(readStart, readEnd - readStart);
              times.read += performance.now() - tRead;
              if (stopFlag || batchStop) return null;
              var dstOff = readStart - absStart;
              xL.set(pcm.l, dstOff);
              xR.set(pcm.r, dstOff);
            }
            if (stopFlag || batchStop) return null;
            wd.stftSend = off();
            var sendE = FP ? FP.epochNow() : null;
            var rep = await A.call({ op: "mdxStft", cfg: cfg, l: xL, r: xR }, [xL.buffer, xR.buffer]);
            wd.stftReply = off();
            wd.stftMs = rep.stftMs; wd.splits = 1;
            var arrE = FP ? FP.epochNow() : null;
            wd.stftOut = nn(rep.wIn != null && sendE != null ? rep.wIn - sendE : null);
            wd.stftBack = nn(rep.wOut != null && arrE != null ? arrE - rep.wOut : null);
            rep.chunkIdx = ci;
            return rep;
          })();
        },
        infer: async function (s, a) {
          var ci = a.chunkIdx;
          var posSec = Math.min(o.total, Math.max(0, ci * cfg.GEN)) / SR;
          setStatus("Bagian " + (o.p + 1) + "/" + o.nPiece + " · chunk " + (s + 1) + "/" + runCount + " (pipeline UVR) · " + clock(posSec));
          setBar((o.p + s / runCount) / o.nPiece);
          times.stft += a.stftMs;
          times.chunks++;
          var est = modelBytes + uvrPipeDepth * (a.inp.byteLength * 2);
          if (est > lastPeakEst) lastPeakEst = est;
          if (IS_MOBILE && s > 0) {
            /* Pacing adaptif Safari/Metal: 6 md saat GPU dingin/cepat, naik ke 16-32 md hanya bila beban/panas meningkat. */
            var uvrPaceMs = lastUvrVocalMs >= 800 ? 32 : (lastUvrVocalMs >= 350 ? 16 : 6);
            await new Promise(function (res) { setTimeout(res, uvrPaceMs); });
            if (stopFlag || batchStop) return null;
          }
          var t = performance.now();
          if (lastInferEnd) times.gpuIdle += t - lastInferEnd;
          var wait = waitOp("inferredMdx");
          var wdi = dw(s);
          wdi.inferStart = off();
          worker.postMessage({ op: "inferMdx", piece: o.p, chunk: s, chunks: runCount, inp: a.inp }, [a.inp.buffer]);
          var inf;
          var chunkTimer = null;
          var chunkTimeoutP = new Promise(function (_, reject) {
            chunkTimer = setTimeout(function () {
              chunkTimer = null;
              killWorker();
              var tErr = new Error("WebGPU UVR tidak merespons >25 detik pada chunk " + (s + 1) + "/" + runCount + " (GPU tidak merespons sementara). Sesi GPU telah direset; matikan 'Mode cepat paralel DSP–GPU — UVR 9482 / 9703' di Performa & Diagnostik lalu tekan Mulai Pisahkan Vokal.");
              tErr.gpuTimeout = true;
              reject(tErr);
            }, 25000);
          });
          try { inf = await Promise.race([wait, chunkTimeoutP]); }
          catch (e) { if (e.cancel || stopFlag) return null; throw e; }
          finally { if (chunkTimer) { clearTimeout(chunkTimer); chunkTimer = null; } }
          lastInferEnd = performance.now();
          wdi.inferEnd = off(); wdi.vocalMs = inf.vocalMs; wdi.guideMs = 0;
          a.inp = null;
          lastUvrVocalMs = inf.vocalMs || 0;
          times.vocal += inf.vocalMs;
          inf.chunkIdx = ci;
          return inf;
        },
        istft: function (s, a, inf) {
          var wdt = dw(s);
          wdt.istftLaunch = off();
          var sendE = FP ? FP.epochNow() : null;
          var segAbs = inf.chunkIdx * cfg.GEN;
          var abs0 = Math.max(segAbs, o.start);
          var abs1 = Math.min(segAbs + cfg.GEN, o.start + o.len);
          var sliceFrom = abs0 - segAbs;
          var sliceLen = Math.max(0, abs1 - abs0);
          var keepFloat = !!(o.runId && inf.chunkIdx === i1 && o.p < o.nPiece - 1);
          return B.call({
            op: "mdxIstft", cfg: cfg, spec: inf.spec,
            packI16: !keepFloat && sliceLen > 0, keepFloat: keepFloat,
            sliceFrom: sliceFrom, sliceLen: sliceLen
          }, [inf.spec.buffer]).then(function (jr) {
            wdt.istftReply = off(); wdt.istftMs = jr.istftMs;
            var arrE = FP ? FP.epochNow() : null;
            wdt.istftOut = nn(jr.wIn != null && sendE != null ? jr.wIn - sendE : null);
            wdt.istftBack = nn(jr.wOut != null && arrE != null ? arrE - jr.wOut : null);
            jr.chunkIdx = inf.chunkIdx;
            return jr;
          });
        },
        write: async function (s, jr) {
          times.istft += jr.istftMs;
          if (jr.i16) {
            var tW = performance.now();
            mergePeakStats(jr);
            await sinkWrite(o.sink, jr.i16);
            jr.i16 = null;
            times.write += performance.now() - tW;
          } else {
            await writeChunkSlice(jr.chunkIdx, jr.l, jr.r);
            if (o.runId && jr.chunkIdx === i1) {
              uvrLastChunk = { runId: o.runId, idx: jr.chunkIdx, l: jr.l, r: jr.r };
            }
          }
          dw(s).writeEnd = off();
        }
      });
      finishedOk = !!r.finished;
    } else {
      finishedOk = true;
    }
    if (rec) { rec.totalMs = off(); rec.ok = finishedOk; }
    return finishedOk ? "ok" : "stop";
  } catch (e) {
    if (e && e.cancel && (stopFlag || batchStop)) {
      if (rec) { rec.totalMs = off(); rec.ok = false; }
      return "stop";
    }
    pieceErrored = true;
    if (rec) { rec.totalMs = off(); rec.ok = false; }
    throw e;
  } finally {
    if (pieceErrored) {
      pool.release(slot, { error: true, terminate: true, reason: "uvr-piece-error" });
    } else if (!finishedOk) {
      if (pool.pendingCount() > 0 || pool.getState() !== "busy") {
        pool.release(slot, { terminate: true, reason: "uvr-stop-inflight" });
      } else {
        pool.release(slot);
      }
    } else {
      pool.release(slot);
    }
    if (rec) {
      rec.poolStats = pool.snapshot();
      pieceDiag.push(rec);
      if (pieceDiag.length > 24) pieceDiag.splice(1, 1);
    }
  }
}

async function runGo(resume, _autoRetry) {
  if (!source || busy) return;
  cancelDspPoolIdleDispose();
  stopFlag = false;
  if (!worker || !loadedKey || loadedKey.split("|")[0] !== currentModel().id || loadedKey.split("|")[1] !== String(effectiveThreads(currentModel())) || loadedKey.split("|")[2] !== effectiveGpuFlag(currentModel())) {
    /* Pilihan model dan thread pengguna dipakai apa adanya; model diambil dari cache browser bila ada. */
    if (worker && !busy) killWorker();
    await prepareModel();
    if (!worker || !loadedKey || stopFlag) return;
  }
  var model = currentModel();
  if (loadedKey.split("|")[0] !== model.id) { setErr(new Error("Model di sesi bukan yang dipilih. Tekan Siapkan model.")); return; }
  if (resume && !resumeValid()) { setErr(new Error("Pengaturan atau berkas berubah sejak proses dihentikan; lanjutkan tidak tersedia. Mulai dari awal.")); return; }
  if (!resume && pieces.length && !confirm("Hasil vokal yang sudah ada akan dihapus, lalu berkas diproses dari awal. Lanjut?")) return;
  var runStartedAt = 0;
  lastProcessingSummary = null;
  lastGpuFailed = false;
  setWarn("");
  $("processTime").textContent = "Menghitung waktu pemrosesan vokal…";
  if ($("pcsel").value === "0") {
    var wholeWavBytes = source.samples * 4;
    var warningLimit = (IS_MOBILE ? 180 : 512) * 1048576;
    if (!batchBusy && wholeWavBytes > warningLimit && !confirm("File ini cukup panjang (±" + mb(wholeWavBytes) + " ruang sementara di perangkat). Tetap lanjut proses penuh?")) {
      $("processTime").textContent = "Pemrosesan belum dimulai.";
      return;
    }
  }
  runStartedAt = performance.now();
  var runId = ++runIdCounter;
  setBusy(true); setErr(null); stopFlag = false; runWasBackgrounded = false;
  modelUsed = model.id;
  var runBackend = prepInfo ? backendLabel(prepInfo) : "WASM";
  var pipeOn = spPipeEl.checked && model.kind === "spleeter" && !!prepInfo && prepInfo.backend === "webgpu";
  var uvrPipeOn = !!(uvrPipeEl && uvrPipeEl.checked && model.kind === "mdx" && prepInfo && prepInfo.backend === "webgpu");
  if (spPipeEl.checked && !pipeOn && model.kind === "spleeter") appendWarn("Mode paralel DSP–GPU Spleeter diabaikan: hanya berlaku saat WebGPU aktif penuh.");
  if (uvrPipeEl && uvrPipeEl.checked && !uvrPipeOn && model.kind === "mdx") appendWarn("Mode paralel DSP–GPU UVR diabaikan: hanya berlaku saat WebGPU aktif penuh.");
  if (pipeOn) runBackend += " + pipeline DSP-GPU" + (spDepthEl.value === "2" ? " (2 jendela)" : "");
  if (uvrPipeOn) runBackend += " + pipeline DSP-GPU (UVR" + (uvrDepthEl && uvrDepthEl.value === "2" ? ", 2 chunk" : "") + ")";
  if (!resume) uvrLastChunk = null;
  var startP = 0, runAudio = 0, runMs = 0, errored = false;
  var runBd = { wall: 0, stft: 0, vocal: 0, guide: 0, istft: 0, read: 0, write: 0, chunks: 0 };
  if (resume) startP = pieces.length;
  else {
    try { await clearStore(); } catch (e) {}
    resetPeakStats();
    $("peakNote").textContent = "";
  var cq0 = $("clipQuickNote"); if (cq0) { cq0.textContent = ""; cq0.hidden = true; }
  }
  var trimRange = getPreTrimRange();
  var rangeStart = trimRange.start;
  var total = trimRange.total;
  var storageNote = "";
  try { storageNote = await checkStorageCapacity(total); if (storageNote && /lebih kecil dari kebutuhan/i.test(storageNote)) appendWarn(storageNote); } catch (e) {}
  var nPiece = Math.ceil(total / PIECE);
  var doneAudio = 0, doneMs = 0;
  pieces.forEach(function (x) { doneAudio += x.samples / SR; doneMs += x.ms || 0; });
  var piecePeakSnap = null;
  try {
    for (var p = startP; p < nPiece; p++) {
      await waitIfBatchPaused();
      if (stopFlag || batchStop) break;
      piecePeakSnap = { peak: peakStats.peak, clipped: peakStats.clipped, samples: peakStats.samples };
      var start = rangeStart + p * PIECE;
      var len = Math.min(PIECE, (rangeStart + total) - start);
      var sink = await beginPiece(p + 1, len);
      activeSink = sink;
      var SUBm = subFor(model);
      var subCount = Math.ceil(len / SUBm);
      var times = { stft: 0, vocal: 0, guide: 0, istft: 0, wall: 0, read: 0, write: 0, chunks: 0, reused: 0, splits: 0, frames: 0, gpuIdle: 0, pipe: 0 };
      var tPiece = performance.now();
      var finished = true;
      var pipeRes = "off";
      if (pipeOn) {
        pipeRes = await runSpleeterPiecePipelined({ p: p, nPiece: nPiece, start: start, len: len, SUBm: SUBm, total: total, model: model, sink: sink, times: times, runId: runId });
        if (pipeRes === "unavailable") { pipeOn = false; pipeRes = "off"; appendWarn("Worker DSP tidak bisa dibuat; memakai jalur bawaan."); }
        else if (pipeRes === "stop") finished = false;
      } else if (uvrPipeOn) {
        try {
          pipeRes = await runUvrPiecePipelined({ p: p, nPiece: nPiece, start: start, len: len, total: total, model: model, sink: sink, times: times, runId: runId });
        } catch (uvrErr) {
          if (uvrErr && (uvrErr.gpuTimeout || uvrErr.dspTimeout) && !stopFlag && !batchStop) {
            /* Auto-fallback mulus tanpa kehilangan bagian yang sudah selesai: reset sink bagian ini, matikan pipeline UVR, dan lanjutkan di jalur stabil. */
            if (piecePeakSnap) peakStats = { peak: piecePeakSnap.peak, clipped: piecePeakSnap.clipped, samples: piecePeakSnap.samples };
            try { await abortSink(sink); } catch (eAb) {}
            uvrPipeOn = false;
            disposeDspPool(uvrErr.dspTimeout ? "dsp-timeout-fallback" : "gpu-timeout-fallback");
            appendWarn(uvrErr.dspTimeout
              ? ("Worker DSP sempat macet; otomatis dilanjutkan dari bagian " + (p + 1) + " dengan jalur stabil tanpa mengulang dari awal.")
              : ("WebGPU sempat macet; otomatis dilanjutkan dari bagian " + (p + 1) + " dengan jalur stabil tanpa mengulang dari awal."));
            if (uvrErr.gpuTimeout || !worker || !loadedKey) {
              setStatus("Memulihkan sesi model untuk bagian " + (p + 1) + "…");
              await prepareModel({ allowWhileBusy: true, keepBusy: true });
            }
            if (stopFlag || batchStop) { finished = false; pipeRes = "stop"; }
            else if (!worker || !loadedKey) {
              throw new Error("Sesi model tidak berhasil dipulihkan setelah timeout pipeline UVR.");
            } else {
              sink = await beginPiece(p + 1, len);
              activeSink = sink;
              pipeRes = "off";
            }
          } else {
            throw uvrErr;
          }
        }
        if (pipeRes === "unavailable") { uvrPipeOn = false; pipeRes = "off"; appendWarn("Worker DSP UVR tidak bisa dibuat; memakai jalur bawaan."); }
        else if (pipeRes === "stop") finished = false;
      }
      if (pipeRes === "off") for (var s = 0; s < subCount; s++) {
        await waitIfBatchPaused();
        if (stopFlag || batchStop) { finished = false; break; }
        var ss = start + s * SUBm;
        var sl = Math.min(SUBm, start + len - ss);
        var span = spanFor(model, ss, sl, total);
        setStatus("Bagian " + (p + 1) + "/" + nPiece + " · mengambil audio " + clock(ss / SR) + "…");
        setBar((p + s / subCount) / nPiece);
        var tRead = performance.now();
        var pcm = await source.read(span.bufStart, span.bufEnd - span.bufStart);
        times.read += performance.now() - tRead;
        if (stopFlag) { finished = false; break; }
        var l = pcm.l, r = pcm.r;
        var wait = waitOp("result");
        worker.postMessage({
          op: "runRange", piece: p, sub: s, subCount: subCount,
          bufStart: span.bufStart, outStart: ss, outLen: sl, runId: runId, l: l, r: r
        }, [l.buffer, r.buffer]);
        var res;
        try { res = await wait; }
        catch (e) {
          if (e.cancel || stopFlag) { finished = false; break; }
          throw e;
        }
        var tWrite = performance.now();
        var i16s = new Int16Array(sl * 2);
        var wrote = writeStereo(i16s, 0, res.l, res.r);
        await sinkWrite(sink, i16s);
        i16s = null;
        times.write += performance.now() - tWrite;
        if (res.peakBytes > lastPeakEst) lastPeakEst = res.peakBytes;
        if (wrote < sl - 2048) setWarn("Bagian " + (p + 1) + " jendela " + (s + 1) + " hanya menulis " + wrote + " dari " + sl + " sampel.");
        times.stft += res.stftMs; times.vocal += res.vocalMs; times.guide += res.guideMs || 0; times.istft += res.istftMs; times.chunks += res.chunks || 0; times.reused += res.reused || 0; times.splits += res.splits || 0; times.frames += res.frames || 0;
        res.l = null; res.r = null;
      }
      if (!finished) {
        if (piecePeakSnap) { peakStats = piecePeakSnap; piecePeakSnap = null; }
        await abortSink(sink);
        break;
      }
      setStatus("Menyimpan hasil vokal bagian " + (p + 1) + "/" + nPiece + "…");
      setBar((p + 0.99) / nPiece);
      var tFinish = performance.now();
      times.wall = tFinish - tPiece;
      var rec = {
        uid: ++recUidCounter,
        role: "vocal", n: p + 1, startSec: start / SR, endSec: (start + len) / SR, samples: len,
        rtf: (times.wall / 1000) / (len / SR), ms: times.wall, model: model.id
      };
      await finishPiece(sink, rec);
      times.write += performance.now() - tFinish;
      times.wall += performance.now() - tFinish;
      rec.ms = times.wall; rec.rtf = (times.wall / 1000) / (len / SR);
      runBd = bdAdd(runBd, times);
      sink = null;
      piecePeakSnap = null;
      pieces.push(rec);
      renderList();
      doneAudio += len / SR;
      doneMs += times.wall;
      runAudio += len / SR;
      runMs += times.wall;
      var rtfAll = (doneMs / 1000) / doneAudio;
      var remain = (total / SR) - doneAudio;
      var eta = rtfAll * remain;
      setStatus("Bagian vokal " + rec.n + "/" + nPiece + " selesai. RTF " + num(rec.rtf, 2)
        + " (STFT " + num(times.stft / 1000, 1) + " + inferensi " + num((times.vocal + times.guide) / 1000, 1)
        + " + ISTFT " + num(times.istft / 1000, 1) + " + baca/tulis " + num((times.read + times.write) / 1000, 1) + "). RTF total " + num(rtfAll, 2)
        + ". Perkiraan sisa " + clock(eta) + ".");
      setBar((p + 1) / nPiece);
    }
    if (stopFlag || batchStop) setStatus("Dihentikan. " + pieces.length + " bagian vokal yang sudah selesai tetap tersedia.");
    else if (pieces.length) {
      setStatus("Selesai. " + pieces.length + " bagian vokal, durasi " + clock(source.samples / SR) + ".");
    }
    var curWarn = ($("warn").textContent || "").trim();
    var finalWarnings = [];
    if (curWarn) finalWarnings.push(curWarn);
    if (storageNote && /lebih kecil dari kebutuhan/i.test(storageNote) && curWarn.indexOf(storageNote) < 0) finalWarnings.push(storageNote);
    if (source.resampled && curWarn.indexOf("Audio diubah ke 44.100 Hz") < 0) finalWarnings.push("Audio diubah ke 44.100 Hz sebelum diproses.");
    setWarn(finalWarnings.join(" "));
  } catch (e) {
    errored = true;
    if (piecePeakSnap) { peakStats = piecePeakSnap; piecePeakSnap = null; }
    setErr(e);
    setStatus("Berhenti karena gagal. Bagian yang sudah selesai tidak dihapus; Worker dibersihkan dan model dimuat ulang saat dilanjutkan.");
    await abortSink(activeSink);
    var gpuFailed = !!((e && e.gpuTimeout) || (prepInfo && prepInfo.backend !== "wasm" && !e.cancel && !e.dsp && !stopFlag));
    lastGpuFailed = gpuFailed;
    killWorker();
    if (gpuFailed) {
      if (runWasBackgrounded) {
        /* Tab berpindah ke aplikasi lain / layar terkunci: jangan matikan WebGPU.
           Cukup bersihkan Worker agar tombol Lanjutkan tetap meneruskan memakai WebGPU. */
        setErr(null);
        if (pieces.length > 0) {
          setStatus("Proses terputus saat pindah aplikasi. Bagian 1–" + pieces.length + " tersimpan; tekan 'Lanjutkan dari bagian terakhir' untuk meneruskan tetap dengan WebGPU.");
        } else {
          setStatus("Proses terputus saat pindah aplikasi. WebGPU tetap aktif — tekan 'Mulai Pisahkan Vokal' untuk mengulang (tip: pilih ukuran bagian 1–2 menit agar bisa dilanjutkan jika terputus).");
        }
        appendWarn("Sesi WebGPU dijeda oleh sistem saat pindah aplikasi, jadi WebGPU tidak dimatikan. Tekan Lanjutkan atau Mulai lagi saat halaman di layar depan.");
      } else {
        gpuEl.checked = false; saveProcessSettings(); paintGpu();
        if (!stopFlag && !batchStop && !batchBusy && !_autoRetry) {
          if (pieces.length > 0) {
            resumeInfo = { name: source.name, samples: source.samples, model: model.id, threads: threadEl.value, piece: PIECE, next: pieces.length };
          }
          setErr(null);
          appendWarn("WebGPU terputus di tengah proses; otomatis melanjutkan dengan WASM agar hasil tetap selesai.");
          setStatus("WebGPU terputus; otomatis beralih ke WASM dan melanjutkan proses…");
          if (hardCancelTimer) { clearTimeout(hardCancelTimer); hardCancelTimer = 0; hardCancelTarget = null; }
          setBusy(false);
          return runGo(pieces.length > 0, true);
        }
        appendWarn("WebGPU gagal saat inferensi, jadi saklar dimatikan otomatis. Tekan Lanjutkan atau Proses lagi untuk memakai WASM.");
      }
    }
  }
  await abortSink(activeSink);
  if (hardCancelTimer) { clearTimeout(hardCancelTimer); hardCancelTimer = 0; hardCancelTarget = null; }
  var elapsedMs = performance.now() - runStartedAt;
  var completedSamples = pieces.reduce(function (sum, rec) { return sum + rec.samples; }, 0);
  var completed = !stopFlag && !batchStop && completedSamples >= source.samples - SR / 2;
  lastProcessingSummary = { name: source.name || "audio", elapsedMs: elapsedMs, completed: completed };
  if (completed) {
    addHistory("Vocal Remover", source.name || "audio", pieces.reduce(function (sum, rec) { return sum + (rec.bytes || 0); }, 0), elapsedMs, processSettingsSummary());
  }
  runLog.push({ model: model.id, req: String(effectiveThreads(model)), act: prepInfo ? prepInfo.envThreads : "?", gpu: runBackend, audioSec: runAudio, wallMs: runMs, bd: runBd, ok: completed ? "ok" : (errored ? "gagal" : "stop") });
  if (runLog.length > 60) runLog.shift();
  if (completed && runAudio > 0 && runMs > 0) {
    recordPersistedRtf(model.id, String(effectiveThreads(model)), rtfBackendTag(model), (runMs / 1000) / runAudio);
  }
  $("peakNote").textContent = peakSummary();
  var cq = $("clipQuickNote");
  if (cq) {
    if (peakStats.samples > 0 && peakStats.clipped > 0) {
      var dbPk = peakStats.peak > 0 ? 20 * Math.log10(peakStats.peak) : 0;
      cq.textContent = "Puncak vokal " + (dbPk >= 0 ? "+" : "") + num(dbPk, 2) + " dBFS (" + peakStats.clipped + " sampel melewati 0 dBFS). Bila ingin bebas kliping, turunkan gain di menu Ekspor.";
      cq.hidden = false;
    } else {
      cq.textContent = "";
      cq.hidden = true;
    }
  }
  if (!completed && pieces.length > 0 && pieces.length < nPiece && !batchBusy) {
    resumeInfo = { name: source.name, samples: source.samples, model: model.id, threads: threadEl.value, piece: PIECE, next: pieces.length };
    appendWarn("Bagian 1–" + pieces.length + " tersimpan. Tekan 'Lanjutkan dari bagian terakhir' untuk meneruskan dengan model dan pengaturan yang sama; hasilnya identik dengan proses tanpa henti.");
  } else resumeInfo = null;
  paintDiag();
  $("processTime").textContent = "Waktu pemrosesan vokal " + (source.name || "audio") + ": " + elapsedLabel(elapsedMs) + " · " + runBackend
    + (completed ? " · selesai" : (stopFlag || batchStop ? " · dihentikan" : " · tidak selesai"))
    + (runBd.wall > 0 ? ". Rincian: " + bdText(runBd) + "." : "");
  uvrLastChunk = null;
  setBusy(false);
  renderList();
  if (!batchBusy) scheduleDspPoolIdleDispose();
  if (pieces.length && !batchBusy && typeof preloadVocalPlayer === "function") {
    preloadVocalPlayer(pieces[0]);
  }
}
$("go").onclick = function () { return runGo(false); };
$("resume").onclick = function () { return runGo(true); };

function wavDataLength(headBuf, totalSize) {
  var u = new Uint8Array(headBuf), v = new DataView(headBuf);
  if (u.length < 44 || u[0] !== 82 || u[1] !== 73 || u[2] !== 70 || u[3] !== 70) throw new Error("Pecahan bukan WAV.");
  if (v.getUint16(22, true) !== 2 || v.getUint16(34, true) !== 16 || v.getUint32(24, true) !== SR) {
    throw new Error("Pecahan bukan stereo 16-bit 44.100 Hz.");
  }
  var data = v.getUint32(40, true);
  if (44 + data > totalSize) throw new Error("WAV pecahan terpotong.");
  return data;
}

$("merge").onclick = async function () {
  if (pieces.length < 2 || busy) return;
  var bytes = 0;
  for (var i = 0; i < pieces.length; i++) bytes += Math.max(0, pieces[i].bytes - 44);
  var msg = "Menggabungkan " + pieces.length + " pecahan, sekitar " + mb(bytes + 44)
    + ". Tidak ada inferensi ulang. Di HP/tablet, menahan gabungan sebesar ini berisiko gagal karena batas RAM. Lanjut?";
  if (!confirm(msg)) return;
  await checkStorageHeadroom(bytes + 44, "Gabung WAV");
  setBusy(true); setErr(null);
  setStatus("Menggabungkan…");
  try {
    var slices = [], pcmBytes = 0;
    for (var k = 0; k < pieces.length; k++) {
      /* Hanya header 44 byte yang dibaca ke memori; data PCM digabung lewat Blob.slice tanpa salinan. */
      var pb = await blobOf(pieces[k]);
      var dataLen = wavDataLength(await pb.slice(0, 44).arrayBuffer(), pb.size);
      slices.push(pb.slice(44, 44 + dataLen));
      pcmBytes += dataLen;
      setBar((k + 1) / pieces.length);
    }
    downloadBlob(new Blob([wavHeader(pcmBytes / 4, SR)].concat(slices), { type: "audio/wav" }), audioBaseName() + ".wav");
    setStatus("Gabungan diunduh. Kalau browser menahan unduhan, tekan Gabung lagi.");
  } catch (e) {
    setErr(e);
    setStatus("Gagal menggabungkan.");
  }
  setBusy(false);
  renderList();
};

/* ---------- Ekspor ---------- */
var exportBusy = false, exportStop = false, mp3W = null, aacOk = false;
var videoInfo = null, videoInfoPromise = null, videoFile = null, videoResult = null, videoEncoded = null, videoExporting = false;
var audioNameAuto = true;
var recUidCounter = 0;
var encodedCache = null; /* { key, source, enc } hasil encode AAC terakhir untuk video */
var videoNameAuto = true;
function autoFillVideoName(label) {
  var el = $("vname");
  if (!el || !videoNameAuto) return;
  el.value = sourceDefaultName(label || "video");
}
var videoUrls = { orig: "", res: "" };
var XKEY = "musicremover-v1-vocal-export";
var KBPS = { mp3: [96, 128, 160, 192, 256, 320], aac: [] };
var AAC_CANDIDATE_KBPS = [96, 128, 160, 192, 256, 320];
var KDEF = { mp3: 192, aac: 160 };

function detectVocalSourceMeta() {
  var f = (source && source.file) || source;
  var name = (source && source.name) || (f && f.name) || "";
  var extMatch = String(name).match(/\.([a-z0-9]{2,5})$/i);
  var ext = extMatch ? extMatch[1].toLowerCase() : "";
  var mime = String((f && f.type) || "").toLowerCase();
  var fmt = "";
  if (mime.indexOf("mpeg") >= 0 || ext === "mp3") fmt = "MP3";
  else if (mime.indexOf("mp4") >= 0 || mime.indexOf("m4a") >= 0 || ext === "m4a" || ext === "aac") fmt = "M4A / AAC";
  else if (mime.indexOf("flac") >= 0 || ext === "flac") fmt = "FLAC";
  else if (mime.indexOf("wav") >= 0 || ext === "wav") fmt = "WAV";
  else if (mime.indexOf("ogg") >= 0 || mime.indexOf("opus") >= 0 || ext === "ogg" || ext === "opus") fmt = "OGG / Opus";
  var isLossyAudioFile = !!(f && !isVideoFile(f) && (fmt === "MP3" || fmt === "M4A / AAC" || fmt === "OGG / Opus"));
  var totalSec = xTotalFrames() / SR;
  var approxKbps = null;
  if (isLossyAudioFile && f.size > 0 && totalSec >= 2) {
    var est = Math.round((f.size * 8) / (totalSec * 1000));
    if (est >= 48 && est <= 512) approxKbps = est;
  }
  return { fmt: fmt, approxKbps: approxKbps, isLossyAudioFile: isLossyAudioFile };
}

function effectiveKbpsList(fmt) {
  var base = (KBPS[fmt] || []).slice().sort(function (a, b) { return a - b; });
  if (!base.length) return [];
  var meta = detectVocalSourceMeta();
  if (meta.approxKbps && meta.isLossyAudioFile) {
    var cap = base[base.length - 1];
    for (var i = 0; i < base.length; i++) {
      if (base[i] >= meta.approxKbps) { cap = base[i]; break; }
    }
    var capped = base.filter(function (k) { return k <= cap; });
    if (capped.length) return capped;
  }
  return base;
}

function syncVideoBitrateOptions(supportedAacKbps) {
  var sel = $("vkbps");
  if (!sel) return;
  var list = Array.isArray(supportedAacKbps) && supportedAacKbps.length
    ? supportedAacKbps.slice().sort(function (a, b) { return a - b; })
    : [];
  var keep = +sel.value;
  sel.replaceChildren();
  if (!list.length) {
    var o0 = document.createElement("option");
    o0.value = ""; o0.textContent = "AAC tidak didukung browser";
    sel.appendChild(o0);
    return;
  }
  list.forEach(function (k) {
    var o = document.createElement("option");
    o.value = String(k); o.textContent = k + " kbps";
    sel.appendChild(o);
  });
  sel.value = list.indexOf(keep) >= 0 ? String(keep) : String(list.indexOf(160) >= 0 ? 160 : list[list.length - 1]);
}

function xSegSec() {
  var v = $("xsplit").value;
  if (v === "custom") {
    var m = parseFloat(String($("xcustom").value).replace(",", "."));
    return isFinite(m) && m >= 0.5 ? Math.round(m * 60) : -1;
  }
  return +v;
}
function xTotalFrames() {
  var t = 0;
  for (var i = 0; i < pieces.length; i++) t += pieces[i].samples;
  return t;
}
function fillKbps() {
  var f = $("xfmt").value, sel = $("xkbps"), keep = +sel.value;
  sel.replaceChildren();
  var list = effectiveKbpsList(f);
  list.forEach(function (k) {
    var o = document.createElement("option");
    o.value = String(k); o.textContent = k + " kbps";
    sel.appendChild(o);
  });
  if (!list.length) { sel.value = ""; return; }
  if (list.indexOf(keep) >= 0) sel.value = String(keep);
  else if (list.indexOf(KDEF[f]) >= 0) sel.value = String(KDEF[f]);
  else sel.value = String(list[list.length - 1]);
}
function saveX() {
  try {
    localStorage.setItem(XKEY, JSON.stringify({
      split: $("xsplit").value, custom: $("xcustom").value, fmt: $("xfmt").value,
      kbps: $("xkbps").value, sr: $("xsr").value, vocalGain: $("xvgain").value,
      trimStart: $("xtrimStart").value, trimEnd: $("xtrimEnd").value,
      fadeIn: $("xfadeIn").value, fadeOut: $("xfadeOut").value
    }));
  } catch (e) {}
}
function xSettings() {
  var total = xTotalFrames();
  var ts = Math.max(0, Math.round(parseFlexibleTimeSec($("xtrimStart").value) * SR));
  var te = Math.max(0, Math.round(parseFlexibleTimeSec($("xtrimEnd").value) * SR));
  ts = Math.min(ts, Math.max(0, total - 1)); te = Math.min(te, Math.max(0, total - ts - 1));
  var output = Math.max(0, total - ts - te);
  var fadeIn = Math.max(0, Math.round((parseFloat(String($("xfadeIn").value).replace(",", ".")) || 0) * SR));
  var fadeOut = Math.max(0, Math.round((parseFloat(String($("xfadeOut").value).replace(",", ".")) || 0) * SR));
  fadeIn = Math.min(fadeIn, output); fadeOut = Math.min(fadeOut, output);
  return { vocalGain: (+$("xvgain").value || 0) / 100,
    trimStartSamples: ts, trimEndSamples: te,
    fadeInSamples: fadeIn, fadeOutSamples: fadeOut, outputSamples: output };
}
function updateGainLabels() {
  $("xvgainLabel").textContent = $("xvgain").value + "%";
}
function audioBaseName() {
  var value = $("xname") && $("xname").value ? $("xname").value : "";
  if (!value.trim()) value = sourceDefaultName(source && source.name);
  value = stripMediaExt(value).replace(/[\\/:*?"<>|\r\n]+/g, "_").trim().slice(0, 110);
  return value || "vokal";
}

function updateExportUi() {
  if (!$("xfmt") || !$("xfmt").options.length) return;
  var f = $("xfmt").value;
  if (f !== "wav") fillKbps();
  $("xcustomWrap").hidden = $("xsplit").value !== "custom";
  $("xkbpsWrap").hidden = f === "wav";
  $("xsrWrap").hidden = f !== "wav";
  var srcInfoEl = $("xsourceInfo");
  if (srcInfoEl) {
    var meta = detectVocalSourceMeta();
    var parts = [];
    if (meta.fmt) parts.push("Format sumber: " + meta.fmt + (meta.approxKbps ? " · ~" + meta.approxKbps + " kbps" : ""));
    if (f !== "wav") {
      var list = effectiveKbpsList(f);
      if (list.length) parts.push("Bitrate ekspor " + f.toUpperCase() + ": " + list[0] + "–" + list[list.length - 1] + " kbps (target encoding, bukan peningkatan kualitas sumber)");
    }
    srcInfoEl.textContent = parts.join(" · ");
    srcInfoEl.hidden = !parts.length;
  }
  var xs = xSettings();
  var total = xs.outputSamples / SR;
  var seg = xSegSec();
  var info = "";
  if (seg < 0) info = "Isi minimal 0,5 menit.";
  else if (!total) info = "Belum ada pecahan. Proses dulu, lalu ekspor.";
  else {
    var per = seg > 0 ? Math.min(seg, total) : total;
    var n = seg > 0 ? Math.ceil(total / seg) : 1;
    var sr = +$("xsr").value, k = +$("xkbps").value;
    var bps = Exporter.bytesPerSec(f, sr, k);
    info = n + " file vokal, tiap file sekitar " + mb(per * bps) + ", total sekitar " + mb(total * bps) + ".";
    if (xs.trimStartSamples || xs.trimEndSamples) info += " Trim aktif; durasi ekspor " + clock(total) + ".";
    if (xs.fadeInSamples || xs.fadeOutSamples) info += " Fade aktif.";
    if (f === "wav" && per * bps > 150 * 1048576) info += " Peringatan: WAV sebesar ini berisiko menutup tab di HP/tablet. Pilih MP3/AAC atau pecah lebih pendek.";
    else if (f === "wav" && (sr !== 44100 || xs.vocalGain !== 1 || xs.trimStartSamples || xs.trimEndSamples || xs.fadeInSamples || xs.fadeOutSamples)) info += " WAV dengan perubahan sample rate, volume, trim, atau fade dirakit di memori.";
  }
  $("xinfo").textContent = info;
  $("xgo").disabled = busy || exportBusy || !pieces.length || seg < 0 || xs.outputSamples <= 0;
  if ($("xnormBtn")) $("xnormBtn").disabled = busy || exportBusy || !pieces.length || xs.outputSamples <= 0;
  $("xpreview").disabled = busy || exportBusy || !pieces.length || xs.outputSamples <= 0;
  if (typeof syncXtrimPlayerUi === "function") syncXtrimPlayerUi(xs);
  $("xstop").disabled = !exportBusy;
  ["xsplit", "xcustom", "xfmt", "xkbps", "xsr", "xvgain", "xtrimStart", "xtrimEnd", "xfadeIn", "xfadeOut", "xname"].forEach(function (id) { $(id).disabled = exportBusy || busy; });
  if (typeof paintAntiClipExport === "function") paintAntiClipExport();
  updateVideoUi();
  updateSourceUi();
  scheduleUiSync();
}

var xtrimAudioUrl = "", xtrimRecUid = 0, xtrimActiveRec = null, xtrimSeekDragging = false;
function xTrimBounds(xs) {
  var s = xs || xSettings();
  var totalSec = xTotalFrames() / SR;
  var startSec = s.trimStartSamples / SR;
  var endSec = Math.max(startSec, totalSec - (s.trimEndSamples / SR));
  return { totalSec: totalSec, startSec: startSec, endSec: endSec, spanSec: Math.max(0, endSec - startSec), vocalGain: s.vocalGain };
}
function resetXtrimPlayer() {
  var xa = $("xtrimAudio");
  if (xa) {
    try { xa.pause(); } catch (e) {}
    if (xa.getAttribute("src")) {
      xa.removeAttribute("src");
      try { xa.load(); } catch (e) {}
    }
  }
  if (xtrimAudioUrl && /^blob:/i.test(xtrimAudioUrl)) {
    try { URL.revokeObjectURL(xtrimAudioUrl); } catch (e) {}
  }
  xtrimAudioUrl = "";
  xtrimRecUid = 0;
  xtrimActiveRec = null;
  if ($("xtrimPlayBtn")) $("xtrimPlayBtn").textContent = "▶ Putar Rentang";
}
function paintXtrimPlayLabel() {
  var xa = $("xtrimAudio"), btn = $("xtrimPlayBtn");
  if (!btn) return;
  btn.textContent = (xa && !xa.paused) ? "⏸ Jeda" : "▶ Putar Rentang";
}
function syncXtrimPlayerUi(xs) {
  var btn = $("xtrimPlayBtn"), tailBtn = $("xtrimTailBtn"), seek = $("xtrimSeek"), tm = $("xtrimTime"), xa = $("xtrimAudio");
  if (!btn || !seek || !tm) return;
  var b = xTrimBounds(xs);
  var dis = busy || exportBusy || !pieces.length || !(b.spanSec > 0.05);
  btn.disabled = dis;
  if (tailBtn) tailBtn.disabled = dis;
  seek.disabled = dis;
  seek.min = String(b.startSec.toFixed(2));
  seek.max = String(Math.max(b.startSec + 0.1, b.endSec).toFixed(2));
  if (xa) xa.volume = Math.max(0, Math.min(1, b.vocalGain));
  if (!xtrimSeekDragging) {
    var cur = b.startSec;
    if (xa && xtrimActiveRec && !xa.paused) {
      cur = Math.max(b.startSec, Math.min(b.endSec, (xtrimActiveRec.startSec || 0) + (xa.currentTime || 0)));
    } else {
      var sv = parseFloat(seek.value);
      if (isFinite(sv) && sv >= b.startSec && sv <= b.endSec) cur = sv;
    }
    seek.value = String(cur.toFixed(2));
    tm.textContent = clock(cur) + " / " + clock(b.endSec);
  }
  paintXtrimPlayLabel();
}
function findPieceAtSec(absSec) {
  var acc = 0;
  for (var i = 0; i < pieces.length; i++) {
    var rec = pieces[i];
    var dur = (rec.samples || 0) / SR;
    if (absSec < acc + dur || i === pieces.length - 1) {
      return { rec: rec, baseSec: acc, localSec: Math.max(0, Math.min(Math.max(0, dur - 0.05), absSec - acc)) };
    }
    acc += dur;
  }
  return null;
}
async function playXtrimAt(targetAbsSec) {
  var xa = $("xtrimAudio"), seek = $("xtrimSeek"), tm = $("xtrimTime");
  if (!xa || !pieces.length || busy || exportBusy) return;
  var b = xTrimBounds();
  if (!(b.spanSec > 0.05)) return;
  var absSec = Math.max(b.startSec, Math.min(Math.max(b.startSec, b.endSec - 0.05), targetAbsSec));
  var hit = findPieceAtSec(absSec);
  if (!hit) return;
  var mainPl = $("player");
  if (mainPl && !mainPl.paused) { try { mainPl.pause(); } catch (e) {} }
  xa.volume = Math.max(0, Math.min(1, b.vocalGain));
  if (xtrimRecUid !== hit.rec.uid || !xa.getAttribute("src")) {
    var streamUrl = typeof opfsStreamUrlFor === "function" ? opfsStreamUrlFor(hit.rec) : "";
    if (xtrimAudioUrl && /^blob:/i.test(xtrimAudioUrl)) {
      try { URL.revokeObjectURL(xtrimAudioUrl); } catch (e) {}
    }
    if (streamUrl) {
      xtrimAudioUrl = streamUrl;
    } else {
      var blob = await playableBlob(hit.rec);
      xtrimAudioUrl = URL.createObjectURL(blob);
    }
    xtrimRecUid = hit.rec.uid;
    xtrimActiveRec = { uid: hit.rec.uid, startSec: hit.baseSec };
    xa.src = xtrimAudioUrl;
    xa.load();
    await new Promise(function (resolve) {
      if (xa.readyState >= 1) { resolve(); return; }
      var done = function () { xa.removeEventListener("loadedmetadata", done); xa.removeEventListener("error", done); resolve(); };
      xa.addEventListener("loadedmetadata", done, { once: true });
      xa.addEventListener("error", done, { once: true });
    });
  } else {
    xtrimActiveRec = { uid: hit.rec.uid, startSec: hit.baseSec };
  }
  try { xa.currentTime = hit.localSec; } catch (e) {}
  if (seek) seek.value = String(absSec.toFixed(2));
  if (tm) tm.textContent = clock(absSec) + " / " + clock(b.endSec);
  try { await xa.play(); }
  catch (e) {
    if (!isPlayGestureErr(e)) $("xst").textContent = "Pratinjau rentang gagal diputar: " + ((e && e.message) || e);
  }
  paintXtrimPlayLabel();
}
if ($("xtrimPlayBtn") && $("xtrimAudio")) {
  var _xa = $("xtrimAudio");
  $("xtrimPlayBtn").onclick = function () {
    if (!_xa.paused) { _xa.pause(); paintXtrimPlayLabel(); return; }
    var b = xTrimBounds();
    var sv = $("xtrimSeek") ? parseFloat($("xtrimSeek").value) : b.startSec;
    var startAt = (isFinite(sv) && sv >= b.startSec && sv < b.endSec - 0.15) ? sv : b.startSec;
    playXtrimAt(startAt);
  };
  if ($("xtrimTailBtn")) {
    $("xtrimTailBtn").onclick = function () {
      var b = xTrimBounds();
      playXtrimAt(Math.max(b.startSec, b.endSec - 5));
    };
  }
  if ($("xtrimSeek")) {
    $("xtrimSeek").addEventListener("input", function () {
      xtrimSeekDragging = true;
      var b = xTrimBounds();
      var v = Math.max(b.startSec, Math.min(b.endSec, parseFloat($("xtrimSeek").value) || b.startSec));
      if ($("xtrimTime")) $("xtrimTime").textContent = clock(v) + " / " + clock(b.endSec);
    });
    $("xtrimSeek").addEventListener("change", function () {
      xtrimSeekDragging = false;
      var b = xTrimBounds();
      var v = Math.max(b.startSec, Math.min(b.endSec, parseFloat($("xtrimSeek").value) || b.startSec));
      if (!_xa.paused || xtrimRecUid) playXtrimAt(v);
    });
  }
  _xa.addEventListener("timeupdate", function () {
    if (!xtrimActiveRec || xtrimSeekDragging) return;
    var b = xTrimBounds();
    var abs = (xtrimActiveRec.startSec || 0) + (_xa.currentTime || 0);
    if (abs >= b.endSec - 0.04) {
      _xa.pause();
      if ($("xtrimSeek")) $("xtrimSeek").value = String(b.startSec.toFixed(2));
      if ($("xtrimTime")) $("xtrimTime").textContent = clock(b.endSec) + " / " + clock(b.endSec);
      paintXtrimPlayLabel();
      return;
    }
    if ($("xtrimSeek")) $("xtrimSeek").value = String(Math.max(b.startSec, Math.min(b.endSec, abs)).toFixed(2));
    if ($("xtrimTime")) $("xtrimTime").textContent = clock(Math.max(b.startSec, abs)) + " / " + clock(b.endSec);
  });
  _xa.addEventListener("pause", paintXtrimPlayLabel);
  _xa.addEventListener("play", paintXtrimPlayLabel);
  _xa.addEventListener("ended", function () {
    var b = xTrimBounds();
    var nextSec = xtrimActiveRec ? (xtrimActiveRec.startSec + (_xa.duration || 0) + 0.05) : b.endSec;
    if (nextSec < b.endSec - 0.1 && pieces.length > 1) {
      playXtrimAt(nextSec);
    } else {
      paintXtrimPlayLabel();
    }
  });
}

if ($("xnormBtn")) {
  $("xnormBtn").onclick = function () {
    if (exportBusy || busy || !$("xvgain")) return;
    var pk = (peakStats && peakStats.peak > 0.001) ? peakStats.peak : 0;
    if (!(pk > 0)) {
      $("xst").textContent = "Volume vokal sudah optimal (100%).";
      return;
    }
    var targetPct = Math.max(50, Math.min(150, Math.round((0.92 / pk) * 100)));
    var curPct = +$("xvgain").value || 100;
    if (Math.abs(targetPct - curPct) <= 2) {
      $("xst").textContent = "Volume vokal sudah optimal (" + curPct + "%).";
      return;
    }
    $("xvgain").value = String(targetPct);
    saveX();
    updateGainLabels();
    updateExportUi();
    $("xst").textContent = "Volume vokal dinormalisasi ke " + targetPct + "% (aman tanpa clipping).";
  };
}
if ($("xshareLast")) {
  $("xshareLast").onclick = function () { shareExportEntry(lastExportedAudio, $("xst")); };
}
if ($("vshareLast")) {
  $("vshareLast").onclick = function () { shareExportEntry(lastExportedVideo, $("vst")); };
}

/* ---------- v10.23.0 (Fase 3): Pintas anti-kliping untuk gain ekspor (tidak mengubah vokal mentah) ---------- */
function antiClipSuggestion() {
  if (!peakStats || !(peakStats.samples > 0) || !(peakStats.clipped > 0) || !(peakStats.peak > 1)) return null;
  var dbPk = 20 * Math.log10(peakStats.peak);
  var targetDb = -(dbPk + 0.5);
  var pct = Math.max(20, Math.min(99, Math.floor(Math.pow(10, targetDb / 20) * 100)));
  var actDb = 20 * Math.log10(pct / 100);
  return { dbPk: dbPk, clipped: peakStats.clipped, pct: pct, actDb: actDb };
}
function paintAntiClipExport() {
  var wrap = $("xAntiClipWrap"), txt = $("xAntiClipText"), btn = $("xAntiClipBtn");
  if (!wrap || !txt || !btn) return;
  var sug = pieces.length ? antiClipSuggestion() : null;
  if (!sug) { wrap.hidden = true; return; }
  var curPct = +($("xvgain") ? $("xvgain").value : 100);
  wrap.hidden = false;
  txt.textContent = "Puncak vokal +" + num(sug.dbPk, 2) + " dBFS (" + sug.clipped + " sampel melewati 0 dBFS saat konversi 16-bit). Saran volume ekspor: "
    + sug.pct + "% (" + num(sug.actDb, 1) + " dB) untuk memberi headroom aman saat encode MP3/AAC tanpa mengubah file vokal mentah.";
  var applied = curPct <= sug.pct;
  btn.textContent = applied ? ("Volume ekspor sudah aman (" + curPct + "%)") : ("Terapkan " + sug.pct + "% (" + num(sug.actDb, 1) + " dB)");
  btn.disabled = exportBusy || busy || applied;
}
if ($("xAntiClipBtn")) {
  $("xAntiClipBtn").onclick = function () {
    if (exportBusy || busy) return;
    var sug = antiClipSuggestion();
    if (!sug || !$("xvgain")) return;
    $("xvgain").value = String(sug.pct);
    saveX();
    updateGainLabels();
    updateExportUi();
    $("xst").textContent = "Volume ekspor diatur ke " + sug.pct + "% (" + num(sug.actDb, 1) + " dB) untuk headroom aman saat encode MP3/AAC. Hasil vokal mentah tetap asli.";
  };
}

function isLosslessAudioFile(f) {
  if (!f) return false;
  var name = String(f.name || "");
  var mime = String(f.type || "").toLowerCase();
  if (/\.(wav|flac|aiff|aif)$/i.test(name)) return true;
  if (/^audio\/(wav|x-wav|wave|vnd\.wave|flac|x-flac|aiff|x-aiff)$/i.test(mime)) return true;
  return false;
}
function sourceAllowsWavExport() {
  var f = (source && source.file) || source;
  return isLosslessAudioFile(f);
}

var savedExportPrefs = null;
function syncExportFormatOptions(preferredFmt) {
  var fx = $("xfmt");
  if (!fx) return;
  var allowWav = sourceAllowsWavExport();
  var prev = preferredFmt || fx.value || (savedExportPrefs && savedExportPrefs.fmt) || "";
  fx.replaceChildren();
  if (allowWav) {
    var oWav = document.createElement("option");
    oWav.value = "wav";
    oWav.textContent = "WAV 16-bit 44,1 kHz (PCM tanpa kompresi)";
    fx.appendChild(oWav);
  }
  var oMp3 = document.createElement("option");
  oMp3.value = "mp3";
  oMp3.textContent = "MP3 (kompresi lossy · siap offline)";
  fx.appendChild(oMp3);
  if (aacOk) {
    var oAac = document.createElement("option");
    oAac.value = "aac";
    oAac.textContent = "AAC / M4A (kompresi lossy · kompatibel luas)";
    fx.appendChild(oAac);
  }
  if (prev && Array.prototype.some.call(fx.options, function (o) { return o.value === prev; })) {
    fx.value = prev;
  } else {
    fx.value = allowWav ? "wav" : "mp3";
  }
  fillKbps();
}

function initExport() {
  var fx = $("xfmt");
  try { savedExportPrefs = JSON.parse(localStorage.getItem(XKEY) || "null"); } catch (e) { savedExportPrefs = null; }
  syncExportFormatOptions();
  function applySaved() {
    var saved = savedExportPrefs;
    if (!saved) return;
    if (saved.split && Array.prototype.some.call($("xsplit").options, function (o) { return o.value === String(saved.split); })) $("xsplit").value = saved.split;
    if (saved.custom) $("xcustom").value = saved.custom;
    syncExportFormatOptions(saved.fmt);
    if (saved.kbps && Array.prototype.some.call($("xkbps").options, function (o) { return o.value === String(saved.kbps); })) $("xkbps").value = String(saved.kbps);
    if (saved.sr && Array.prototype.some.call($("xsr").options, function (o) { return o.value === String(saved.sr); })) $("xsr").value = saved.sr;
    if (saved.vocalGain != null) $("xvgain").value = saved.vocalGain;
    if (saved.trimStart != null) $("xtrimStart").value = saved.trimStart;
    if (saved.trimEnd != null) $("xtrimEnd").value = saved.trimEnd;
    if (saved.fadeIn != null) $("xfadeIn").value = saved.fadeIn;
    if (saved.fadeOut != null) $("xfadeOut").value = saved.fadeOut;
  }
  applySaved();
  fillKbps();
  updateExportUi();
  var probeAac = typeof Exporter.aacSupportedBitrates === "function"
    ? Exporter.aacSupportedBitrates(SR, AAC_CANDIDATE_KBPS)
    : Exporter.aacSupported(SR, 160).then(function (ok) { return ok ? [96, 128, 160, 192, 256] : []; });
  probeAac.then(function (supportedRates) {
    KBPS.aac = Array.isArray(supportedRates) ? supportedRates : [];
    aacOk = KBPS.aac.length > 0;
    if ($("guideCapabilityInfo")) {
      $("guideCapabilityInfo").textContent = aacOk
        ? "WebCodecs AudioEncoder (mp4a.40.2, 44.100 Hz) didukung pada browser ini untuk bitrate: " + KBPS.aac.join(", ") + " kbps (ekspor M4A dan penggantian audio video aktif)."
        : "WebCodecs AudioEncoder AAC (mp4a.40.2, 44.100 Hz) tidak didukung pada browser/perangkat ini. Ekspor M4A dan penggantian audio video dinonaktifkan; ekspor MP3 (dan WAV untuk sumber lossless) tetap tersedia.";
    }
    syncVideoBitrateOptions(KBPS.aac);
    syncExportFormatOptions(fx.value || (savedExportPrefs && savedExportPrefs.fmt));
    if (aacOk && savedExportPrefs && savedExportPrefs.fmt === "aac") applySaved();
    else if (!aacOk && fx.value === "aac") {
      fx.value = sourceAllowsWavExport() ? "wav" : "mp3";
      fillKbps();
      saveX();
    }
    updateExportUi();
  });
}
["xsplit", "xcustom", "xsr", "xkbps", "xvgain", "xtrimStart", "xtrimEnd", "xfadeIn", "xfadeOut"].forEach(function (id) {
  $(id).onchange = $(id).oninput = function () { saveX(); updateGainLabels(); updateExportUi(); };
});
$("xfmt").onchange = function () { fillKbps(); saveX(); updateExportUi(); };
$("xname").oninput = function () { audioNameAuto = !$("xname").value.trim(); };
$("vname").oninput = function () { videoNameAuto = !$("vname").value.trim(); };

/* ---------- Video: replace source audio with the processed vocal track ---------- */
function isVideoFile(f) {
  if (!f) return false;
  if (f.type && /^video\//i.test(f.type)) return true;
  return /\.(mp4|mov|m4v|3gp|3g2|webm|avi|mkv)$/i.test(f.name || "");
}
function revokeVideoUrl(k) {
  if (videoUrls[k]) { try { URL.revokeObjectURL(videoUrls[k]); } catch (e) {} videoUrls[k] = ""; }
}
function releaseVideoPreviewCompat() {
  revokePreviewUrl(videoPreviewCompatUrl); videoPreviewCompatUrl = "";
  revokePreviewUrl(videoPreviewAudioUrl); videoPreviewAudioUrl = "";
}
function clearVideo(options) {
  options = options || {};
  videoPreviewToken++;
  videoLoadToken++;
  remoteLowerPreviewToken++;
  var v = $("vview"), a = $("vviewAudio");
  unbindPreviewAudio(v);
  stopSyncAudio(a);
  if (v) { try { v.pause(); } catch (e) {} v.onloadedmetadata = null; v.onerror = null; v.removeAttribute("src"); try { v.load(); } catch (e) {} }
  releaseVideoPreviewCompat();
  revokeVideoUrl("orig"); revokeVideoUrl("res");
  videoInfo = null; videoInfoPromise = null; videoFile = null; videoResult = null; videoEncoded = null;
  if ($("vcard")) { $("vcard").hidden = true; $("vinfo").textContent = ""; $("vmeta").textContent = ""; $("vst").textContent = ""; $("vdiag").textContent = ""; $("vcmpw").hidden = true; }
  updateVideoUi();
}
async function showVideoPreview(kind, keep) {
  var v = $("vview"), a = $("vviewAudio"), url = kind ? videoUrls[kind] : "";
  if (!v) return false;
  var token = ++videoPreviewToken;
  function isCurrent() { return token === videoPreviewToken && !!videoFile && videoUrls[kind] === url; }
  var t = 0, playing = false;
  if (keep) { try { t = v.currentTime || 0; playing = !v.paused && !v.ended; } catch (e) {} }
  unbindPreviewAudio(v);
  stopSyncAudio(a);
  releaseVideoPreviewCompat();
  if (!url) { v.removeAttribute("src"); try { v.load(); } catch (e) {} return false; }
  v.onerror = null;
  $("vmeta").textContent = "Memuat preview video…";
  var direct = await waitForVideo(v, url, isCurrent, kind === "res" ? 30000 : 12000);
  if (!isCurrent()) return false;
  function restorePlayback() {
    try { if (t > 0 && t < v.duration) v.currentTime = t; } catch (e) {}
    if (playing) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
  }
  function makeMeta(prefix) {
    var meta = [];
    if (isFinite(v.duration)) meta.push(clock(v.duration));
    if (v.videoWidth && v.videoHeight) meta.push(v.videoWidth + " × " + v.videoHeight);
    if (videoFile) meta.push(mb(videoFile.size));
    return (prefix ? prefix + " · " : "") + meta.join(" · ");
  }
  if (direct) {
    $("vmeta").textContent = makeMeta("");
    restorePlayback();
    return true;
  }
  if (!isCurrent()) return false;
  if (!videoInfo && videoInfoPromise) {
    try { await videoInfoPromise; } catch (e) {}
  }
  if (!isCurrent()) return false;
  var previewFile = kind === "res" && videoResult && videoResult.blob ? videoResult.blob : videoFile;
  if (previewFile && videoInfo && videoInfo.videoCodec === "vp09" && window.Vp9Webm) {
    $("vmeta").textContent = "Sumber VP9 tidak dapat diputar langsung. Menyiapkan preview WebM sementara…";
    try {
      var refs = {};
      var vp9ok = await playVp9Compat(v, a, previewFile, isCurrent, refs);
      if (!isCurrent()) { revokePreviewUrl(refs.video); revokePreviewUrl(refs.audio); return false; }
      if (vp9ok) {
        videoPreviewCompatUrl = refs.video || "";
        videoPreviewAudioUrl = refs.audio || "";
        $("vmeta").textContent = makeMeta("Preview VP9 WebM sementara · video asli tidak diubah");
        if (refs.audioError) $("vdiag").textContent = "Video VP9 dapat dipratinjau, tetapi audio pendamping tidak tersedia: " + refs.audioError;
        else $("vdiag").textContent = "Preview memakai kontainer WebM sementara; file sumber dan jalur ekspor tetap asli.";
        restorePlayback();
        return true;
      }
    } catch (e) {
      if (isCurrent()) $("vdiag").textContent = "Kompatibilitas VP9: " + cleanClipText(e && e.message || e, 220);
    }
  }
  if (!isCurrent()) return false;
  if (kind === "res") {
    $("vmeta").textContent = "Preview hasil gabungan belum bisa dimuat browser. Coba pilih Video asli lalu Hasil vokal lagi; file hasil tetap bisa diunduh dan dicek di pemutar lain.";
    return false;
  }
  var codec = videoInfo && videoInfo.videoCodec === "vp09" ? "VP9" : "format/kodek sumber";
  $("vmeta").textContent = "Browser ini tidak dapat memutar preview " + codec + ". File asli tetap tersedia untuk pemrosesan audio; preview tidak dikonversi dengan menurunkan kualitas.";
  return false;
}
async function loadVideo(f, options) {
  options = options || {};
  clearVideo();
  if (!isVideoFile(f)) return;
  videoFile = f;
  autoFillVideoName(f.name);
  var loadToken = ++videoLoadToken;
  $("vcard").hidden = false;
  videoUrls.orig = URL.createObjectURL(f);
  $("vinfo").textContent = "Memeriksa struktur video untuk ekspor tanpa encode ulang…";
  videoInfoPromise = Mp4Mux.analyze(f).then(function (info) {
    if (loadToken !== videoLoadToken || videoFile !== f) return null;
    videoInfo = info;
    return info;
  }).catch(function (e) {
    if (loadToken !== videoLoadToken || videoFile !== f) return null;
    videoInfo = { ok: false, reason: "Struktur video tidak dapat dianalisis untuk ekspor: " + (e.message || e) };
    return videoInfo;
  });
  showVideoPreview("orig");
  var analyzed = await videoInfoPromise;
  if (loadToken !== videoLoadToken || videoFile !== f) return;
  videoInfo = analyzed;
  paintVideo();
}
function videoComplete() {
  return !!source && pieces.length > 0 && xTotalFrames() >= source.samples - 1;
}
function videoEstimate() {
  if (!videoInfo || !videoInfo.ok) return null;
  try { return Mp4Mux.estimate(videoInfo, +$("vkbps").value, SR); } catch (e) { return null; }
}
function paintVideo() {
  if (!videoFile) { $("vcard").hidden = true; updateVideoUi(); return; }
  $("vcard").hidden = false;
  if (videoInfo && videoInfo.ok) {
    var codec = /^(hvc1|hev1|dvh1|dvhe)$/.test(videoInfo.videoCodec) ? "HEVC" : (videoInfo.videoCodec === "vp09" ? "VP9" : "H.264");
    var mkvNote = videoInfo.mkv ? " (dari MKV -> MP4)" : "";
    $("vinfo").textContent = "Video " + codec + mkvNote + ". Trek video asli dipertahankan tanpa encode ulang; hanya audio yang diganti dengan hasil vokal." + (codec === "VP9" ? " VP9 dipertahankan untuk ekspor MP4; preview memakai WebM sementara bila browser mendukungnya. MOV dinonaktifkan." : "");
  } else {
    $("vinfo").textContent = (videoInfo && videoInfo.reason) || "Video dapat dipratinjau, tetapi belum dapat dianalisis untuk ekspor.";
  }
  updateVideoUi();
}
function setVcmpMode(mode, switchPreview) {
  vcmpMode = mode === "orig" ? "orig" : "res";
  if ($("vcmpOrig")) $("vcmpOrig").setAttribute("aria-pressed", vcmpMode === "orig" ? "true" : "false");
  if ($("vcmpRes")) $("vcmpRes").setAttribute("aria-pressed", vcmpMode === "res" ? "true" : "false");
  if (switchPreview) showVideoPreview(vcmpMode, true);
}
function setVcmpDisabled(disabled) {
  if ($("vcmpOrig")) $("vcmpOrig").disabled = !!disabled;
  if ($("vcmpRes")) $("vcmpRes").disabled = !!disabled;
}
function updateVideoUi() {
  if (!$("vcard") || $("vcard").hidden) return;
  var ok = !!(videoInfo && videoInfo.ok);
  var est = videoEstimate();
  var tooBig = !!(est && est.tooBig);
  var done = videoComplete();
  var vp9 = !!(videoInfo && videoInfo.videoCodec === "vp09");
  var movOption = $("vbrand") && $("vbrand").querySelector('option[value="mov"]');
  if (movOption) {
    movOption.disabled = vp9;
    if (vp9 && $("vbrand").value === "mov") $("vbrand").value = "mp4";
  }
  $("vdl").textContent = "Unduh Video";
  $("vgo").disabled = busy || exportBusy || !ok || (!!est && tooBig) || !done || !aacOk;
  $("vgo").textContent = "Simpan Vokal ke Video";
  $("vdl").disabled = !videoResult || exportBusy;
  $("vstop").disabled = !videoExporting;
  ["vkbps", "vbrand", "vorigGain", "vofs"].forEach(function (id) { $(id).disabled = busy || exportBusy; });
  $("vorigGainLabel").textContent = $("vorigGain").value + "%";
  setVcmpDisabled(exportBusy);
  if (exportBusy) return;
  if (videoResult) return;
  if (!ok) return;
  if (!est) $("vst").textContent = "Ukuran hasil video tidak dapat diperkirakan. Ekspor video dinonaktifkan demi keamanan berkas.";
  else if (tooBig) $("vst").textContent = "Perkiraan hasil melewati batas offset 4 GB yang didukung. Gunakan video yang lebih kecil atau ekspor audionya saja.";
  else if (!aacOk) $("vst").textContent = "Browser ini tidak menyediakan encoder AAC yang diperlukan untuk ekspor video.";
  else if (!source) $("vst").textContent = "Audio video belum berhasil dibaca. Periksa format dan trek audio sumber.";
  else if (!pieces.length) $("vst").textContent = "Proses vokal terlebih dahulu. Preview video asli sudah tersedia.";
  else if (!done) $("vst").textContent = "Menunggu seluruh bagian vokal selesai diproses sebelum video dapat diekspor.";
  else $("vst").textContent = "Siap. Perkiraan ukuran hasil " + mb(est.bytes) + ". Audio asli dicampur " + $("vorigGain").value + "%. " + (vp9 ? "VP9 akan disalin apa adanya ke MP4 tanpa encode ulang. " : "Video tidak di-encode ulang. ") + "Pilih bitrate/format, lalu tekan Simpan Vokal ke Video.";
}
function videoBaseName() {
  var n = stripMediaExt($("vname").value || "").replace(/[\\/:*?"<>|\r\n]/g, "").trim().slice(0, 110);
  if (n) return n;
  return sourceDefaultName(videoFile && videoFile.name ? videoFile.name : "video");
}
function buildVideoResult(options) {
  options = options || {};
  var shift = Math.max(-500, Math.min(500, +$("vofs").value || 0));
  var a = { frames: videoEncoded.frames, asc: videoEncoded.asc, sr: videoEncoded.sr, priming: videoEncoded.priming, shiftMs: shift };
  var selectedBrand = $("vbrand").value;
  if (videoInfo.videoCodec === "vp09" && selectedBrand === "mov") selectedBrand = "mp4";
  var out = Mp4Mux.remux(videoInfo, a, selectedBrand);
  /* Safari dapat menolak MOV; preview MP4 mempertahankan isi audio/video yang sama. */
  var preview = out.ext === "mov" ? Mp4Mux.remux(videoInfo, a, "mp4") : out;
  videoResult = out;
  revokeVideoUrl("res");
  videoUrls.res = URL.createObjectURL(preview.blob);
  $("vcmpw").hidden = false;
  setVcmpMode(vcmpMode === "orig" ? "orig" : "res", vcmpMode !== "orig");
  var note = out.ext === "mov" ? " Preview memakai MP4; file unduhan tetap MOV." : "";
  if (videoEncoded.priming < Exporter.AAC_PRIMING) note += " AAC priming disesuaikan oleh encoder; periksa sinkronisasi sebelum memakai hasil.";
  $("vst").textContent = "Selesai: " + mb(out.bytes) + " (." + out.ext + "). Putar preview, bandingkan dengan video asli, lalu unduh." + note;
  $("vdiag").textContent = "Info ekspor: AAC " + $("vkbps").value + " kbps · audio asli " + $("vorigGain").value + "% · priming=" + videoEncoded.priming + " · offset=" + shift + " ms · format=" + out.ext;
  $("vdl").disabled = false;
  if (!options.skipHistory) {
    addHistory("Video", videoBaseName() + "." + out.ext, out.bytes, undefined, { vformat: out.ext, vkbps: $("vkbps").value });
  }
}
function rebuildVideoIfReady() {
  if (!videoEncoded || exportBusy || !videoInfo || !videoInfo.ok) return;
  try { buildVideoResult({ skipHistory: true }); } catch (e) { setErr(e); $("vst").textContent = "Gagal menyusun ulang video. Periksa format atau offset audio."; }
}
if ($("vcmpOrig")) $("vcmpOrig").onclick = function () { setVcmpMode("orig", true); };
if ($("vcmpRes")) $("vcmpRes").onclick = function () { setVcmpMode("res", true); };
$("vkbps").onchange = function () {
  /* Bitrate is part of the AAC encoder configuration; a previous result must not be mislabeled. */
  if (videoResult || videoEncoded) {
    videoResult = null; videoEncoded = null; revokeVideoUrl("res");
    $("vcmpw").hidden = true;
    if (videoUrls.orig) showVideoPreview("orig", true);
    $("vdiag").textContent = "";
  }
  updateVideoUi();
};
$("vbrand").onchange = rebuildVideoIfReady;
$("vofs").onchange = rebuildVideoIfReady;
$("vorigGain").oninput = function () { $("vorigGainLabel").textContent = $("vorigGain").value + "%"; };
$("vorigGain").onchange = function () {
  if (videoResult || videoEncoded) {
    videoResult = null; videoEncoded = null; revokeVideoUrl("res");
    $("vcmpw").hidden = true;
    if (videoUrls.orig) showVideoPreview("orig", true);
    $("vdiag").textContent = "";
  }
  updateVideoUi();
};
/* Encode AAC memakai ulang hasil terakhir bila semua masukan identik: pecahan vokal yang sama,
   bitrate sama, campuran audio asli sama (dan sumber sama bila audio asli dicampur). Format
   video dan geser audio tidak memengaruhi encode, jadi cukup menyusun ulang kontainer. */
function encodeCacheKey() {
  return [+$("vkbps").value, +$("vorigGain").value || 0,
    pieces.map(function (r) { return r.uid || (r.n + ":" + r.samples); }).join(",")].join("|");
}
function takeCachedEncode() {
  if (!encodedCache || !pieces.length || encodedCache.key !== encodeCacheKey()) return null;
  if ((+$("vorigGain").value || 0) > 0 && encodedCache.source !== source) return null;
  return encodedCache.enc;
}
function rememberEncode(enc) {
  encodedCache = enc ? { key: encodeCacheKey(), source: source, enc: enc } : null;
}
$("vgo").onclick = async function () {
  if (exportBusy || busy || !videoComplete() || !videoInfo) return;
  var estVidBytes = (videoFile ? videoFile.size : 0) + pieces.reduce(function (s, p) { return s + (p.bytes || 0); }, 0);
  await checkStorageHeadroom(estVidBytes, "Ekspor video");
  if (!aacOk) return;
  videoExporting = true; exportBusy = true; exportStop = false; videoResult = null; videoEncoded = null;
  revokeVideoUrl("res"); $("vcmpw").hidden = true; $("vdiag").textContent = "";
  if (videoUrls.orig) showVideoPreview("orig", true);
  setErr(null); updateExportUi(); setBar(0);
  try {
    if (!videoInfo || !videoInfo.ok) throw new Error((videoInfo && videoInfo.reason) || "Video sumber belum siap untuk ekspor.");
    if (exportStop) throw new Error("Ekspor dihentikan.");
    var cachedEnc = takeCachedEncode();
    var enc;
    if (cachedEnc) {
      $("vst").textContent = "Pengaturan audio sama dengan encode sebelumnya; memakai hasil AAC yang sudah ada tanpa encode ulang…";
      enc = cachedEnc;
    } else {
    $("vst").textContent = "Mengencode hasil vokal ke AAC…";
    enc = await Exporter.encodeAac({
      pieces: pieces.map(function (rec) { return { samples: rec.samples, getBlob: function () { return blobOf(rec); } }; }),
      vocalGain: 1, trimStartSamples: 0, trimEndSamples: 0, fadeInSamples: 0, fadeOutSamples: 0,
      originalGain: (+$("vorigGain").value || 0) / 100,
      originalRead: (+$("vorigGain").value || 0) > 0 && source ? source.read : null,
      kbps: +$("vkbps").value,
      shouldStop: function () { return exportStop; },
      onProgress: function (fr) { setBar(fr); $("vst").textContent = "Mengencode hasil vokal ke AAC… " + Math.round(fr * 100) + "%"; }
    });
    }
    if (enc.stopped) $("vst").textContent = "Ekspor video dihentikan.";
    else {
      $("vst").textContent = "Menyusun ulang trek video…";
      videoEncoded = { frames: enc.frames, asc: enc.asc, sr: enc.sr, priming: enc.priming, diag: enc.diag };
      rememberEncode(videoEncoded);
      buildVideoResult();
    }
  } catch (e) {
    setErr(e);
    $("vst").textContent = "Ekspor video gagal: " + (e.message || e);
  } finally {
    setBar(null); videoExporting = false; exportBusy = false; exportStop = false; updateExportUi();
  }
};
$("vstop").onclick = function () {
  if (!videoExporting) return;
  exportStop = true;
  $("vst").textContent = "Permintaan berhenti dikirim; pengambilan atau pemrosesan lokal akan dihentikan secepatnya…";
};
$("vdl").onclick = async function () {
  if (!videoResult) return;
  downloadBlob(videoResult.blob, videoBaseName() + "." + videoResult.ext);
};

$("xpreview").onclick = async function () {
  if (exportBusy || busy || !pieces.length) return;
  var xs = xSettings();
  if (xs.outputSamples <= 0) return;
  exportBusy = true; exportStop = false; updateExportUi(); setErr(null); setBar(null);
  $("xst").textContent = "Membuat preview 30 detik dari setelan saat ini…";
  try {
    var preview = await Exporter.preview({
      pieces: pieces.map(function (rec) { return { samples: rec.samples, getBlob: function () { return blobOf(rec); } }; }),
      vocalGain: xs.vocalGain,
      trimStartSamples: xs.trimStartSamples, trimEndSamples: xs.trimEndSamples,
      fadeInSamples: xs.fadeInSamples, fadeOutSamples: xs.fadeOutSamples,
      previewSeconds: 30, shouldStop: function () { return exportStop; },
      onProgress: function (fr) { $("xst").textContent = "Membuat preview… " + Math.round(fr * 100) + "%"; }
    });
    if (preview.stopped) $("xst").textContent = "Preview dihentikan.";
    else {
      var pl = $("player");
      pl.pause();
      if (typeof abSwitchToken !== "undefined") abSwitchToken++;
      if (typeof abVocalRec !== "undefined") abVocalRec = null;
      if (typeof curRecIdx !== "undefined") curRecIdx = -1;
      if (typeof abMode !== "undefined") abMode = "preview";
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = URL.createObjectURL(preview.blob);
      pl.src = audioUrl;
      pl.load();
      if (typeof paintAb === "function") paintAb();
      var prevAutoplayHeld = false;
      try { await pl.play(); }
      catch (playError) { prevAutoplayHeld = true; }
      $("xst").textContent = prevAutoplayHeld
        ? "Preview " + clock(preview.duration) + " siap di pemutar audio di atas. Ketuk tombol Play pada pemutar untuk mendengarkan (preview tidak diunduh)."
        : "Preview " + clock(preview.duration) + " diputar dengan setelan saat ini. Preview tidak diunduh.";
    }
  } catch (e) { setErr(e); $("xst").textContent = "Preview gagal dibuat: " + ((e && e.message) || e); }
  finally { setBar(null); exportBusy = false; exportStop = false; updateExportUi(); }
};

$("xstop").onclick = function () {
  if (!exportBusy) return;
  exportStop = true;
  $("xst").textContent = "Menghentikan ekspor secepatnya…";
};

$("xgo").onclick = async function () {
  if (exportBusy || busy || !pieces.length) return;
  var seg = xSegSec();
  if (seg < 0) return;
  var f = $("xfmt").value;
  var xs = xSettings();
  var total = xs.outputSamples / SR;
  var n = seg > 0 ? Math.ceil(total / seg) : 1;
  if (n > 1 && !confirm("Akan mengunduh " + n + " file berurutan. Browser mungkin meminta izin unduhan berganda. Lanjut?")) return;
  exportBusy = true; exportStop = false;
  setErr(null); updateExportUi();
  $("xst").textContent = "Menyiapkan ekspor " + f.toUpperCase() + "…";
  await checkStorageHeadroom(xs.outputSamples * 4, "Ekspor audio");
  var base = audioBaseName();
  var made = 0;
  var xStartedAt = performance.now();
  try {
    var res = await Exporter.run({
      pieces: pieces.map(function (rec) { return { samples: rec.samples, getBlob: function () { return blobOf(rec); } }; }),
      vocalGain: xs.vocalGain,
      trimStartSamples: xs.trimStartSamples, trimEndSamples: xs.trimEndSamples,
      fadeInSamples: xs.fadeInSamples, fadeOutSamples: xs.fadeOutSamples,
      segSec: seg, fmt: f, kbps: +$("xkbps").value, sr: +$("xsr").value,
      shouldStop: function () { return exportStop; },
      mp3Worker: function () { if (!mp3W) mp3W = new Worker("encoder.js?v=" + ASSET_V); return mp3W; },
      nameFor: function (k, cnt, ext) { return base + (cnt > 1 ? "-bagian-" + pad2(k + 1) : "") + "." + ext; },
      onProgress: function (k, cnt, fr) {
        var pct = Math.min(100, Math.max(0, Math.round(fr * 100)));
        $("xst").textContent = "Mengekspor file " + (k + 1) + "/" + cnt + " (" + f.toUpperCase() + ") · " + pct + "%";
        setBar((k + fr) / cnt);
      },
      onFile: function (blob, name) {
        made++;
        downloadBlob(blob, name);
        $("xst").textContent = "Diunduh (" + made + "/" + n + "): " + name + " (" + mb(blob.size) + ")";
      }
    });
    var xDurTxt = elapsedLabel(performance.now() - xStartedAt);
    $("xst").textContent = res.stopped
      ? "Ekspor dihentikan (" + xDurTxt + "). " + made + " file sudah diunduh."
      : "Selesai dalam " + xDurTxt + ". " + made + " file diunduh. Kalau browser menahan sebagian, izinkan lalu ekspor lagi.";
  } catch (e) {
    setErr(e);
    $("xst").textContent = "Ekspor gagal: " + ((e && e.message) || e) + (made ? (" (" + made + " file sudah diunduh sebelumnya).") : "");
  } finally {
    if (mp3W) { try { mp3W.terminate(); } catch (e) {} mp3W = null; }
    setBar(null);
    exportBusy = false;
    exportStop = false;
    updateExportUi();
  }
};

$("pcsel").onchange = function () { saveProcessSettings(); applyPiece(); };
$("pccustom").onchange = function () { saveProcessSettings(); applyPiece(); };
$("pccustom").oninput = function () { saveProcessSettings(); applyPiece(); };
document.addEventListener("visibilitychange", function () {
  if (document.hidden && (busy || exportBusy || batchBusy)) {
    appendWarn("Tab masuk background. Browser mobile dapat menangguhkan tab; biarkan halaman tetap terbuka dan jangan kunci layar sampai proses selesai.");
    setStatus("Tab sedang di background. Proses tidak dijamin berjalan jika browser menangguhkan halaman.");
  } else if (document.hidden && IS_MOBILE && !anyBusy()) {
    disposeDspPool("mobile-background-idle");
  } else if (!document.hidden && !(busy || exportBusy || batchBusy)) {
    var curSt = ($("st").textContent || "").trim();
    if (!curSt || curSt.indexOf("Tab sedang di background") === 0) {
      setStatus("Halaman aktif kembali.");
    }
  }
});
window.addEventListener("beforeunload", function (ev) {
  if (busy || exportBusy || batchBusy || videoExporting) { ev.preventDefault(); ev.returnValue = ""; }
});
/* v10.22.4 (Fase 2): Cabut semua Object URL aktif saat halaman ditutup/ditinggalkan agar memori Safari langsung lega. */
function releaseAllObjectUrls() {
  if (audioUrl) { try { URL.revokeObjectURL(audioUrl); } catch (e) {} audioUrl = ""; }
  if (typeof revokeAbOrigUrl === "function") revokeAbOrigUrl();
  if (typeof revokeVideoUrl === "function") { revokeVideoUrl("orig"); revokeVideoUrl("res"); }
  if (typeof revokePreviewUrl === "function") {
    if (typeof linkPreviewObjectUrl !== "undefined" && linkPreviewObjectUrl) { revokePreviewUrl(linkPreviewObjectUrl); linkPreviewObjectUrl = ""; }
    if (typeof linkPreviewCompatUrl !== "undefined" && linkPreviewCompatUrl) { revokePreviewUrl(linkPreviewCompatUrl); linkPreviewCompatUrl = ""; }
    if (typeof linkPreviewAudioUrl !== "undefined" && linkPreviewAudioUrl) { revokePreviewUrl(linkPreviewAudioUrl); linkPreviewAudioUrl = ""; }
    if (typeof videoPreviewCompatUrl !== "undefined" && videoPreviewCompatUrl) { revokePreviewUrl(videoPreviewCompatUrl); videoPreviewCompatUrl = ""; }
    if (typeof videoPreviewAudioUrl !== "undefined" && videoPreviewAudioUrl) { revokePreviewUrl(videoPreviewAudioUrl); videoPreviewAudioUrl = ""; }
    if (typeof remoteVocalPreviewUrl !== "undefined" && remoteVocalPreviewUrl) { revokePreviewUrl(remoteVocalPreviewUrl); remoteVocalPreviewUrl = ""; }
  }
  var va = $("vviewAudio");
  if (va && va._vpPreviewObjectUrl) { try { URL.revokeObjectURL(va._vpPreviewObjectUrl); } catch (e) {} va._vpPreviewObjectUrl = ""; }
  if (typeof revokeAllDownloadUrls === "function") revokeAllDownloadUrls();
  if (typeof notifier !== "undefined" && notifier && notifier.ac) {
    try { notifier.ac.close(); } catch (e) {}
    notifier.ac = null;
  }
}
window.addEventListener("pagehide", releaseAllObjectUrls);

/* ===== Fase C: ringkasan pengaturan untuk riwayat, pakai ulang, ekspor ===== */
function selectedText(sel) { var o = sel && sel.options && sel.options[sel.selectedIndex]; return o ? o.text : ""; }
function processSettingsSummary() {
  var m = currentModel();
  var o = { model: m.id, modelLabel: m.label, threads: String(effectiveThreads(m)), piece: $("pcsel").value, pieceLabel: selectedText($("pcsel")), xfmt: $("xfmt").value, webgpu: effectiveGpuFlag(m), sppipe: spPipeEl.checked ? "1" : "0", uvrpipe: (uvrPipeEl && uvrPipeEl.checked) ? "1" : "0", uvrdepth: uvrDepthEl ? uvrDepthEl.value : "2", spdepth: spDepthEl.value };
  if (prepInfo) o.backend = backendLabel(prepInfo);
  if ($("pcsel").value === "custom") o.pccustom = String($("pccustom").value);
  return o;
}
function setSelectIfPresent(sel, value) {
  if (value == null || !sel) return false;
  for (var i = 0; i < sel.options.length; i++) {
    if (sel.options[i].value === String(value)) {
      if (sel.value !== String(value)) { sel.value = String(value); sel.dispatchEvent(new Event("change", { bubbles: true })); }
      return true;
    }
  }
  return false;
}
function applyHistorySettings(entry) {
  var s = entry && entry.settings;
  if (!s) return "Entri ini tidak menyimpan pengaturan.";
  if (busy || batchBusy || exportBusy || videoExporting) return "Tunggu proses selesai sebelum memakai pengaturan dari riwayat.";
  var done = [];
  if (setSelectIfPresent(modelEl, s.model)) done.push("model");
  if (setSelectIfPresent(threadEl, s.threads)) done.push("thread");
  if (s.webgpu != null && gpuSupport.state === "ok" && (String(s.webgpu) === "1") !== gpuEl.checked) {
    gpuEl.checked = String(s.webgpu) === "1";
    gpuEl.dispatchEvent(new Event("change", { bubbles: true }));
    done.push("WebGPU");
  }
  if (setSelectIfPresent($("pcsel"), s.piece)) {
    done.push("segmen");
    if (s.piece === "custom" && s.pccustom != null) { $("pccustom").value = s.pccustom; $("pccustom").dispatchEvent(new Event("input", { bubbles: true })); }
  }
  if (setSelectIfPresent($("xfmt"), s.xfmt)) done.push("format ekspor");
  saveProcessSettings();
  return done.length ? "Pengaturan dipakai dari riwayat: " + done.join(", ") + ". Tekan Mulai Pisahkan Vokal untuk menjalankan." : "Pilihan dari riwayat tidak tersedia lagi di perangkat ini.";
}
function initHistoryUi() {
  $("historyMore").onclick = function () { historyShowAll = !historyShowAll; paintHistory(); };
  $("historyClear").onclick = function () { $("historyConfirm").hidden = false; $("historyClearYes").focus(); };
  $("historyClearNo").onclick = function () { $("historyConfirm").hidden = true; $("historyClear").focus(); };
  $("historyClearYes").onclick = function () { $("historyConfirm").hidden = true; clearHistory(); };
  $("historyExport").onclick = function () {
    var blob = new Blob([historyExportText()], { type: "application/json" });
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "musicremover-riwayat-" + localDateStamp() + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  };
}

/* ===== Fase B: lapisan UI alur/bar aksi/menu. Tidak mengubah logika proses, DSP, atau ekspor. ===== */
var flowReady = false, flowScrolled = false, inlinePickVisible = false, inlineBatchVisible = false, inlinePrimaryVisible = false;
function isComplete() { return pieces.length > 0 && !busy && !resumeValid(); }
function anyBusy() { return !!(busy || batchBusy || exportBusy || videoExporting); }
function setIfChanged(el, prop, val) { if (el && el[prop] !== val) el[prop] = val; }
function currentStepIndex() {
  var sourceDone = !!(source || (typeof activeSrcTab !== "undefined" && activeSrcTab === "batch" && batchQueue.length > 0));
  var procDone = isComplete();
  var setupDone = !!(sourceDone && (busy || batchBusy || pieces.length > 0 || resumeValid()));
  var done = [sourceDone, setupDone, procDone, false];
  return { done: done, cur: procDone ? 3 : done.indexOf(false) };
}
function updateSteps() {
  var stInfo = currentStepIndex();
  var done = stInfo.done, cur = stInfo.cur;
  var items = $("steps").children;
  for (var i = 0; i < items.length; i++) {
    var st = done[i] ? "done" : (i === cur ? "current" : "todo");
    if (items[i].getAttribute("data-state") !== st) items[i].setAttribute("data-state", st);
    if (st === "current") { if (!items[i].hasAttribute("aria-current")) items[i].setAttribute("aria-current", "step"); }
    else if (items[i].hasAttribute("aria-current")) items[i].removeAttribute("aria-current");
    var tag = items[i].querySelector(".sr-only");
    var label = st === "done" ? " (selesai)" : (st === "current" ? " (langkah saat ini)" : "");
    if (label && !tag) { tag = document.createElement("span"); tag.className = "sr-only"; items[i].appendChild(tag); }
    if (tag) tag.textContent = label;
  }
}
function updateConditionalCards() {
  var show = pieces.length > 0;
  var rc = $("resultCard"), ec = $("exportCard");
  if (rc && rc.hidden !== !show) rc.hidden = !show;
  if (ec && ec.hidden !== !show) ec.hidden = !show;
  if (window.VPStudio && typeof window.VPStudio.syncDock === "function") window.VPStudio.syncDock();
  if (!show) { flowScrolled = false; return; }
  if (!flowScrolled && !batchBusy && !isTypingTarget(document.activeElement)) {
    flowScrolled = true;
    if (window.VPStudio && typeof window.VPStudio.openResultsPanel === "function") {
      window.VPStudio.openResultsPanel({ scroll: true, panel: "result" });
    } else {
      var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      try { rc.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" }); } catch (e) { rc.scrollIntoView(); }
    }
  }
}
function isTypingTarget(el) {
  if (!el) return false;
  var t = (el.tagName || "").toUpperCase();
  if (t === "SELECT" || t === "TEXTAREA") return true;
  if (t === "INPUT") return !/^(range|checkbox|radio|file|button|submit)$/i.test(el.type || "");
  return false;
}
var AB_TARGET = { batchstop: "batchStop", stop: "stop", xstop: "xstop", vstop: "vstop", resume: "resume", go: "go" };
var STEP_STAGE_LABELS = ["Langkah 1 · Sumber", "Langkah 2 · Pengaturan", "Langkah 3 · Proses", "Langkah 4 · Hasil & Ekspor"];
function updateActionBar() {
  var barEl = $("actionBar"), main = $("abMain"), mode, label, disabled = false;
  if (batchBusy) { mode = "batchstop"; label = "Berhenti batch"; }
  else if (busy) { mode = "stop"; label = "Berhenti"; }
  else if (exportBusy) { mode = "xstop"; label = "Berhenti ekspor"; }
  else if (videoExporting) { mode = "vstop"; label = "Berhenti video"; }
  else if (!$("resume").hidden && !$("go").disabled) { mode = "resume"; label = "Lanjutkan"; }
  else if (!source) {
    if (typeof activeSrcTab !== "undefined" && activeSrcTab === "batch") {
      mode = "pick-batch";
      label = "Tambah file";
    } else {
      mode = "pick";
      label = "Pilih berkas";
    }
  }
  else if (isComplete()) { mode = "export"; label = "Lihat Hasil"; }
  else { mode = "go"; label = "Mulai Pisahkan Vokal"; disabled = $("go").disabled; }
  if (main.getAttribute("data-mode") !== mode) main.setAttribute("data-mode", mode);
  setIfChanged(main, "textContent", label);
  setIfChanged(main, "disabled", disabled);
  var stInfo = currentStepIndex();
  var stageEl = $("abStage"), pctEl = $("abPct");
  if (stageEl) setIfChanged(stageEl, "textContent", STEP_STAGE_LABELS[stInfo.cur] || STEP_STAGE_LABELS[0]);
  var pctTxt = ($("audioStagePct") && $("audioStagePct").textContent) ? $("audioStagePct").textContent : "";
  if (pctEl) setIfChanged(pctEl, "textContent", pctTxt);
  var src = batchBusy ? $("batchStatus") : (exportBusy ? $("xst") : (videoExporting ? $("vst") : (modelPrepBusy && $("modelStageText") ? $("modelStageText") : $("st"))));
  var text = (src && src.textContent || "").trim() || "Siap.";
  setIfChanged($("abStatus"), "textContent", text);
  var w = $("bar").style.width || "0%";
  if ($("abFill").style.width !== w) $("abFill").style.width = w;
  var hideDuplicateCta = !anyBusy() && (
    (mode === "pick" && (typeof activeSrcTab === "undefined" || activeSrcTab === "local") && inlinePickVisible) ||
    (mode === "pick-batch" && typeof activeSrcTab !== "undefined" && activeSrcTab === "batch" && inlineBatchVisible) ||
    ((mode === "go" || mode === "resume") && inlinePrimaryVisible)
  );
  if (barEl) barEl.classList.toggle("is-inline-cta", !!hideDuplicateCta);
  var h = barEl ? barEl.offsetHeight : 0;
  if (h && document.documentElement.style.getPropertyValue("--ab-h") !== h + "px") document.documentElement.style.setProperty("--ab-h", h + "px");
}
function updateFlowUi() {
  if (!flowReady) return;
  updateConditionalCards();
  updateSteps();
  updateActionBar();
}
function initFlowUi() {
  $("abMain").onclick = function () {
    var mode = this.getAttribute("data-mode");
    if (mode === "pick") { if (typeof selectSourceTab === "function") selectSourceTab("local"); $("file").click(); return; }
    if (mode === "pick-batch") {
      if (typeof selectSourceTab === "function") selectSourceTab("batch");
      if ($("batchFiles") && !$("batchFiles").disabled) $("batchFiles").click();
      return;
    }
    if (mode === "export") {
      var rc = $("resultCard"), ec = $("exportCard");
      var wantPanel = (rc && !rc.hidden) ? "result" : "export";
      if (window.VPStudio && typeof window.VPStudio.openResultsPanel === "function") {
        window.VPStudio.openResultsPanel({ scroll: true, panel: wantPanel });
        return;
      }
      var dest = (rc && !rc.hidden) ? rc : ec;
      if (dest && !dest.hidden) dest.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    var target = AB_TARGET[mode] && $(AB_TARGET[mode]);
    if (target && !target.disabled) target.click();
  };
  Array.prototype.forEach.call($("steps").children, function (li) {
    function jumpStep() {
      var tid = li.getAttribute("data-target");
      var dest = tid ? $(tid) : null;
      if (dest && dest.hidden) dest = $("processCard");
      if (!dest) return;
      var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      try { dest.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" }); } catch (e) { dest.scrollIntoView(); }
    }
    li.addEventListener("click", jumpStep);
    li.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); jumpStep(); }
    });
  });
  if (typeof IntersectionObserver === "function") {
    try {
      var ctaObs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.target.id === "localDropBox") inlinePickVisible = en.isIntersecting;
          else if (en.target.id === "batchFilesBtn") inlineBatchVisible = en.isIntersecting;
          else if (en.target.id === "primaryActionsWrap") inlinePrimaryVisible = en.isIntersecting;
        });
        scheduleUiSync();
      }, { threshold: 0.65 });
      if ($("localDropBox")) ctaObs.observe($("localDropBox"));
      if ($("batchFilesBtn")) ctaObs.observe($("batchFilesBtn"));
      if ($("primaryActionsWrap")) ctaObs.observe($("primaryActionsWrap"));
    } catch (e) {}
  }
  document.addEventListener("focusin", function (ev) { if (isTypingTarget(ev.target)) document.body.classList.add("kbd"); });
  document.addEventListener("focusout", function () {
    setTimeout(function () { if (!isTypingTarget(document.activeElement)) document.body.classList.remove("kbd"); }, 60);
  });
  var guide = $("guideDialog");
  function runtimeFilesForOffline() {
    var files = ["ort/ort-wasm-simd-threaded.wasm"];
    if (gpuSupport && gpuSupport.state === "ok") {
      files.push("ort/ort-wasm-simd-threaded.jsep.wasm");
    }
    return files;
  }
  async function checkRuntimeReadiness() {
    var appInstalled = false, runtimeCached = false, modelCached = false;
    var rtFiles = runtimeFilesForOffline();
    var cachedCount = 0;
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) appInstalled = true;
      var appCacheName = "mr-app-" + ASSET_V;
      if (self.caches && await caches.has(appCacheName)) {
        var ac = await caches.open(appCacheName);
        if (!appInstalled && await ac.match(new URL("index.html", location.href).href, { ignoreSearch: true })) appInstalled = true;
        for (var r = 0; r < rtFiles.length; r++) {
          if (await ac.match(new URL(rtFiles[r], location.href).href, { ignoreSearch: true })) cachedCount++;
        }
        runtimeCached = cachedCount === rtFiles.length;
      }
    } catch (e) {}
    try {
      for (var i = 0; i < MODELS.length; i++) {
        if (modelCachedMap[MODELS[i].id]) { modelCached = true; break; }
      }
    } catch (e) {}
    var offlineReady = appInstalled && runtimeCached && modelCached;
    var rtLabel = rtFiles.length > 1 ? "WASM + WebGPU" : "WASM";
    var rtStatus = runtimeCached ? "Tercache (" + cachedCount + "/" + rtFiles.length + ")" : (cachedCount > 0 ? "Sebagian (" + cachedCount + "/" + rtFiles.length + ")" : "Belum dicache");
    var listEl = $("offlineReadinessList");
    if (listEl) {
      listEl.replaceChildren();
      [
        ["Aplikasi terpasang", appInstalled ? "Ya (Service Worker aktif)" : "Belum terpasang"],
        ["Runtime ONNX (" + rtLabel + ")", rtStatus],
        ["Model tersimpan", modelCached ? "Ada model di mr-models-v1" : "Belum ada model di cache"],
        ["Siap proses offline", offlineReady ? "Siap sepenuhnya" : "Belum lengkap"]
      ].forEach(function (pair) {
        var cell = document.createElement("div");
        cell.className = "model-detail-cell";
        var sp = document.createElement("span"); sp.textContent = pair[0];
        var st = document.createElement("strong"); st.textContent = pair[1];
        cell.appendChild(sp); cell.appendChild(st);
        listEl.appendChild(cell);
      });
    }
    return { appInstalled: appInstalled, runtimeCached: runtimeCached, modelCached: modelCached, offlineReady: offlineReady, rtFiles: rtFiles };
  }
  async function prepareRuntimeOffline() {
    var btn = $("prepRuntimeBtn"), msg = $("prepRuntimeMsg");
    var rtFiles = runtimeFilesForOffline();
    if (btn) btn.disabled = true;
    try {
      var ac = self.caches ? await caches.open("mr-app-" + ASSET_V) : null;
      var downloaded = 0;
      for (var i = 0; i < rtFiles.length; i++) {
        var rtFile = rtFiles[i];
        var fullUrl = new URL(rtFile, location.href).href;
        if (ac && await ac.match(fullUrl, { ignoreSearch: true })) continue;
        if (msg) msg.textContent = "Menyiapkan runtime " + rtFile + " (" + (i + 1) + "/" + rtFiles.length + ") ke cache aplikasi…";
        var res = await fetch(rtFile, { cache: "reload" });
        if (!res || !res.ok) throw new Error("HTTP " + (res ? res.status : "gagal") + " untuk " + rtFile);
        var buf = await res.arrayBuffer();
        if (ac) {
          var wrapped = new Response(buf, {
            status: 200,
            headers: {
              "Content-Type": res.headers.get("Content-Type") || "application/wasm",
              "Cross-Origin-Embedder-Policy": "require-corp",
              "Cross-Origin-Opener-Policy": "same-origin",
              "Cross-Origin-Resource-Policy": "same-origin"
            }
          });
          await ac.put(fullUrl, wrapped);
        }
        downloaded++;
      }
      if (msg) {
        msg.textContent = downloaded > 0
          ? "Runtime ONNX (" + rtFiles.length + " berkas) berhasil dicache untuk penggunaan offline."
          : "Seluruh runtime ONNX (" + rtFiles.length + " berkas) sudah tersimpan di cache offline.";
      }
    } catch (e) {
      if (msg) msg.textContent = "Gagal menyiapkan runtime offline: " + ((e && e.message) || e) + ". Pastikan perangkat sedang online.";
    } finally {
      if (btn) btn.disabled = false;
      checkRuntimeReadiness();
    }
  }
  async function deleteSingleModelCache(modelId) {
    var msgEl = $("perModelCacheMsg");
    if (anyBusy()) {
      if (msgEl) msgEl.textContent = "Tunggu sampai pemrosesan selesai sebelum menghapus cache model.";
      return;
    }
    var m = MODELS.find(function (x) { return x.id === modelId; });
    if (!m) return;
    try {
      if (worker && loadedKey && loadedKey.split("|")[0] === m.id) {
        killWorker();
        setBusy(false);
      }
      if (self.caches && await caches.has(MODEL_CACHE_NAME)) {
        var box = await caches.open(MODEL_CACHE_NAME);
        for (var i = 0; i < m.parts.length; i++) {
          var pt = m.parts[i];
          if (pt.url) await box.delete(pt.url);
          if (Array.isArray(pt.urls)) {
            for (var j = 0; j < pt.urls.length; j++) await box.delete(pt.urls[j]);
          }
        }
      }
      modelCachedMap[m.id] = false;
      await refreshModelCacheMap();
      paintModelCard();
      paintDetail();
      if (typeof paintStorage === "function") paintStorage();
      if (typeof paintPerModelCacheList === "function") paintPerModelCacheList();
      if (msgEl) msgEl.textContent = "Cache untuk " + m.label + " dihapus dari " + MODEL_CACHE_NAME + ".";
    } catch (e) {
      if (msgEl) msgEl.textContent = "Gagal menghapus cache " + m.label + ": " + ((e && e.message) || e);
    }
  }
  paintPerModelCacheList = function () {
    var busyNow = anyBusy();
    var targets = [$("perModelCacheList"), $("settingsModelCacheList")];
    targets.forEach(function (list, tIdx) {
      if (!list) return;
      list.replaceChildren();
      var isSettings = tIdx === 1;
      var shown = 0;
      MODELS.forEach(function (m) {
        var cached = !!modelCachedMap[m.id];
        if (isSettings && !cached) return;
        shown++;
        var li = document.createElement("div");
        li.className = "model-detail-cell";
        li.style.display = "flex";
        li.style.justifyContent = "space-between";
        li.style.alignItems = "center";
        li.style.gap = "8px";
        li.style.marginBottom = "6px";
        var info = document.createElement("div");
        var title = document.createElement("strong");
        title.textContent = m.label + " (" + (m.precisionLabel || "FP32") + ")";
        var meta = document.createElement("div");
        meta.className = "sub";
        meta.textContent = (isModelBundled(m) ? "Bundel aplikasi" : "Unduh HuggingFace") + " · " + m.bytesLabel + (m.parts.length > 1 ? " (" + m.parts.length + " bagian)" : "") + (isSettings ? "" : (" · " + (cached ? "Tersimpan di cache" : "Belum dicache")));
        info.appendChild(title);
        info.appendChild(meta);
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ghost";
        btn.setAttribute("data-del-model", m.id);
        btn.textContent = isSettings ? "Hapus" : "Hapus cache";
        btn.disabled = !cached || busyNow;
        btn.onclick = function () { deleteSingleModelCache(m.id); };
        li.appendChild(info);
        li.appendChild(btn);
        list.appendChild(li);
      });
      if (isSettings && shown === 0) {
        var empty = document.createElement("p");
        empty.className = "sub";
        empty.style.margin = "0";
        empty.textContent = "Belum ada model tersimpan di perangkat.";
        list.appendChild(empty);
      }
    });
  };
  if ($("prepRuntimeBtn")) $("prepRuntimeBtn").onclick = prepareRuntimeOffline;
  if ($("bgWarnDismissBtn") && $("bgWarnBanner")) {
    $("bgWarnDismissBtn").onclick = function () { $("bgWarnBanner").hidden = true; };
  }
  if ($("inAppBanner") && window.VPMobile && typeof window.VPMobile.detectInAppBrowser === "function") {
    var iab = window.VPMobile.detectInAppBrowser(navigator, window);
    var dismissedInApp = false;
    try { dismissedInApp = sessionStorage.getItem("mr-inapp-dismissed") === "1"; } catch (e) {}
    if (iab.shouldWarn && !dismissedInApp) $("inAppBanner").hidden = false;
    if ($("inAppDismissBtn")) {
      $("inAppDismissBtn").onclick = function () {
        $("inAppBanner").hidden = true;
        try { sessionStorage.setItem("mr-inapp-dismissed", "1"); } catch (e) {}
      };
    }
  }
  function openGuide() {
    $("guideVersion").textContent = ($("ver").textContent || "").replace(/^Music Remover · /, "Music Remover ") + ".";
    document.body.classList.add("dlg-open");
    if (typeof checkRuntimeReadiness === "function") checkRuntimeReadiness();
    if (typeof guide.showModal === "function") { try { guide.showModal(); } catch (e) { guide.setAttribute("open", ""); } }
    else guide.setAttribute("open", "");
  }
  function closeGuide() {
    if (typeof guide.close === "function" && guide.open) guide.close(); else guide.removeAttribute("open");
    document.body.classList.remove("dlg-open");
    $("navGuide").focus();
  }
  $("navGuide").onclick = openGuide;
  $("guideClose").onclick = closeGuide;
  guide.addEventListener("close", function () { document.body.classList.remove("dlg-open"); });
  guide.addEventListener("cancel", function () { document.body.classList.remove("dlg-open"); });
  guide.addEventListener("keydown", function (ev) { if (ev.key === "Escape") closeGuide(); });
  guide.addEventListener("click", function (ev) { if (ev.target === guide) closeGuide(); });
  /* ---------- Dialog Pengaturan: tampilan, layar, notifikasi, penyimpanan, reset ---------- */
  var settings = $("settingsDialog");
  var MODEL_CACHES = [MODEL_CACHE_NAME];
  async function countModelFiles() {
    if (!self.caches) return null;
    var n = 0;
    for (var i = 0; i < MODEL_CACHES.length; i++) {
      try { if (await caches.has(MODEL_CACHES[i])) n += (await (await caches.open(MODEL_CACHES[i])).keys()).length; } catch (e) {}
    }
    return n;
  }
  async function paintStorage() {
    var lines = [], st = navigator.storage, persisted = false;
    try { var t = await window.VPMobile.storageStatus(navigator, mb); if (t) lines.push(t); } catch (e) {}
    var n = await countModelFiles();
    if (n != null) lines.push("Model tersimpan di perangkat: " + n + " berkas" + (n ? "." : " (diunduh saat pertama kali dipakai)."));
    $("storageInfo").textContent = lines.join("\n") || "Status penyimpanan tidak tersedia di browser ini.";
    try { persisted = !!(st && typeof st.persisted === "function" && await st.persisted()); } catch (e) {}
    $("storagePersist").disabled = !(st && typeof st.persist === "function") || persisted;
    $("storageClear").disabled = !n;
  }
  function openSettings() {
    $("resetBox").hidden = true; $("resetMsg").textContent = "";
    $("clearBox").hidden = true; $("storageMsg").textContent = "";
    if (anyBusy()) {
      $("storageInfo").textContent = "Proses pemisahan sedang berjalan. Status penyimpanan & hapus cache aktif kembali setelah proses selesai.";
      $("storagePersist").disabled = true;
      $("storageClear").disabled = true;
    } else {
      paintStorage();
    }
    document.body.classList.add("dlg-open");
    if (typeof settings.showModal === "function") { try { settings.showModal(); } catch (e) { settings.setAttribute("open", ""); } }
    else settings.setAttribute("open", "");
  }
  function closeSettings() {
    if (typeof settings.close === "function" && settings.open) settings.close(); else settings.removeAttribute("open");
    document.body.classList.remove("dlg-open");
    $("navSettings").focus();
  }
  $("navSettings").onclick = openSettings;
  $("settingsClose").onclick = closeSettings;
  settings.addEventListener("close", function () { document.body.classList.remove("dlg-open"); });
  settings.addEventListener("cancel", function () { document.body.classList.remove("dlg-open"); });
  settings.addEventListener("keydown", function (ev) { if (ev.key === "Escape") closeSettings(); });
  settings.addEventListener("click", function (ev) { if (ev.target === settings) closeSettings(); });
  /* ---------- Dialog Performa, Detail Model, & Diagnostik (v10.22.3) ---------- */
  var perfDlg = $("perfDialog");
  var perfReturnEl = null;
  var perfTabs = [
    { id: "perf",  btn: $("perfTabBtnMain"),  panel: $("perfPanelMain"),  title: "Pengaturan Lanjutan & Performa" },
    { id: "model", btn: $("perfTabBtnModel"), panel: $("perfPanelModel"), title: "Detail Teknis Model" },
    { id: "diag",  btn: $("perfTabBtnDiag"),  panel: $("perfPanelDiag"),  title: "Diagnostik Runtime & Uji Banding" }
  ];
  function selectPerfTab(tabId, focusBtn) {
    var found = perfTabs[0];
    if (tabId === "model" && typeof refreshModelCacheMap === "function") refreshModelCacheMap();
    perfTabs.forEach(function (t) {
      var active = t.id === tabId;
      if (active) found = t;
      if (t.btn) {
        t.btn.setAttribute("aria-selected", active ? "true" : "false");
        t.btn.tabIndex = active ? 0 : -1;
      }
      if (t.panel) t.panel.hidden = !active;
    });
    var ttl = $("perfTitle");
    if (ttl && found) ttl.textContent = found.title;
    if (perfDlg) perfDlg.scrollTop = 0;
    if (tabId === "diag") paintDiag();
    if (tabId === "model") { paintDetail(); if (typeof paintPerModelCacheList === "function") paintPerModelCacheList(); }
    if (tabId === "perf") { paintModelSession(); syncPipeUi(); }
    if (focusBtn && found && found.btn) found.btn.focus();
  }
  function finishPerfClose() {
    document.body.classList.remove("dlg-open");
    var ret = perfReturnEl;
    perfReturnEl = null;
    if (ret && typeof ret.focus === "function") {
      try { ret.focus(); } catch (e) {}
    }
  }
  function openPerfDialog(tabId, triggerEl) {
    if (!perfDlg) return;
    perfReturnEl = triggerEl || document.activeElement;
    selectPerfTab(tabId || "perf", false);
    document.body.classList.add("dlg-open");
    if (typeof perfDlg.showModal === "function") { try { perfDlg.showModal(); } catch (e) { perfDlg.setAttribute("open", ""); } }
    else perfDlg.setAttribute("open", "");
    perfDlg.scrollTop = 0;
  }
  function closePerfDialog() {
    if (!perfDlg) return;
    if (typeof perfDlg.close === "function" && perfDlg.open) {
      perfDlg.close();
    } else {
      perfDlg.removeAttribute("open");
      finishPerfClose();
    }
  }
  if (perfDlg) {
    perfTabs.forEach(function (t, idx) {
      if (!t.btn) return;
      t.btn.onclick = function () { selectPerfTab(t.id, false); };
      t.btn.addEventListener("keydown", function (ev) {
        if (ev.key === "ArrowRight") { ev.preventDefault(); selectPerfTab(perfTabs[(idx + 1) % perfTabs.length].id, true); }
        else if (ev.key === "ArrowLeft") { ev.preventDefault(); selectPerfTab(perfTabs[(idx + perfTabs.length - 1) % perfTabs.length].id, true); }
        else if (ev.key === "Home") { ev.preventDefault(); selectPerfTab(perfTabs[0].id, true); }
        else if (ev.key === "End") { ev.preventDefault(); selectPerfTab(perfTabs[perfTabs.length - 1].id, true); }
      });
    });
    if ($("openPerfTab")) $("openPerfTab").onclick = function () { openPerfDialog("perf", $("openPerfTab")); };
    if ($("openModelTab")) $("openModelTab").onclick = function () { if (typeof paintPerModelCacheList === "function") paintPerModelCacheList(); if (typeof refreshModelCacheMap === "function") refreshModelCacheMap(); openPerfDialog("model", $("openModelTab")); };
    if ($("openDiagTab")) $("openDiagTab").onclick = function () { openPerfDialog("diag", $("openDiagTab")); };
    if ($("openPerfFromSettings")) $("openPerfFromSettings").onclick = function () {
      if (typeof settings.close === "function" && settings.open) settings.close();
      else settings.removeAttribute("open");
      openPerfDialog("perf", $("navSettings"));
    };
    if ($("diagErrClear")) $("diagErrClear").onclick = function () {
      sessionErrLog = [];
      paintDiagErrors();
    };
    if ($("perfClose")) $("perfClose").onclick = closePerfDialog;
    perfDlg.addEventListener("close", finishPerfClose);
    perfDlg.addEventListener("cancel", function (ev) { ev.preventDefault(); closePerfDialog(); });
    perfDlg.addEventListener("keydown", function (ev) { if (ev.key === "Escape") { ev.preventDefault(); closePerfDialog(); } });
    perfDlg.addEventListener("click", function (ev) { if (ev.target === perfDlg) closePerfDialog(); });
  }

  $("storagePersist").onclick = async function () {
    var m = $("storageMsg");
    try {
      var ok = await navigator.storage.persist();
      m.textContent = ok ? "Penyimpanan persisten diberikan." : "Browser tidak memberi izin persisten. Menambahkan web ini ke Layar Utama biasanya membantu.";
    } catch (e) { m.textContent = "Browser ini tidak mendukung permintaan penyimpanan persisten."; }
    paintStorage();
  };
  $("storageClear").onclick = function () {
    if (anyBusy()) { $("storageMsg").textContent = "Tunggu sampai proses selesai sebelum menghapus data model."; return; }
    $("storageMsg").textContent = ""; $("clearBox").hidden = false; $("clearYes").focus();
  };
  $("clearNo").onclick = function () { $("clearBox").hidden = true; $("storageClear").focus(); };
  $("clearYes").onclick = async function () {
    $("clearBox").hidden = true;
    if (anyBusy()) { $("storageMsg").textContent = "Tunggu sampai proses selesai sebelum menghapus data model."; return; }
    try {
      if (worker || loadedKey) { killWorker(); setBusy(false); }
      for (var i = 0; i < MODEL_CACHES.length; i++) await caches.delete(MODEL_CACHES[i]);
      modelCachedMap = {};
      await refreshModelCacheMap();
      paintModelCard();
      if (typeof paintPerModelCacheList === "function") paintPerModelCacheList();
      $("storageMsg").textContent = "Data model dihapus. Model diunduh ulang saat dibutuhkan.";
    } catch (e) { $("storageMsg").textContent = "Gagal menghapus data model: " + ((e && e.message) || e); }
    paintStorage();
  };
  $("resetSettings").onclick = function () {
    if (anyBusy()) { $("resetMsg").textContent = "Tunggu sampai proses selesai sebelum mereset pengaturan."; return; }
    $("resetMsg").textContent = ""; $("resetBox").hidden = false; $("resetYes").focus();
  };
  $("resetNo").onclick = function () { $("resetBox").hidden = true; $("resetSettings").focus(); };
  $("resetYes").onclick = function () {
    if (anyBusy()) { $("resetMsg").textContent = "Tunggu sampai proses selesai sebelum mereset pengaturan."; $("resetBox").hidden = true; return; }
    try { localStorage.removeItem(PROCESS_SETTINGS_KEY); } catch (e) {}
    $("resetMsg").textContent = "Pengaturan direset. Memuat ulang…";
    location.reload();
  };
  var pwaBar = $("pwaUpdateBar"), pwaReload = $("pwaReloadBtn"), pwaDismiss = $("pwaDismissBtn"), pwaNote = $("pwaUpdateNote");
  window.__vpShowUpdateBanner = function () {
    if (pwaBar) pwaBar.hidden = false;
  };
  if (window.__vpUpdatePending && pwaBar) pwaBar.hidden = false;
  if (pwaReload) pwaReload.onclick = function () {
    if (anyBusy()) {
      if (pwaNote) pwaNote.textContent = "Tunggu proses selesai dulu sebelum memuat ulang agar hasil tidak hilang.";
      return;
    }
    if (typeof window.__mrApplySwUpdate === "function") window.__mrApplySwUpdate();
    else location.reload();
  };
  if (pwaDismiss) pwaDismiss.onclick = function () {
    if (pwaBar) pwaBar.hidden = true;
  };
  flowReady = true;
  updateFlowUi();
  /* v10.21.0: updateFlowUi digerakkan oleh event (scheduleUiSync) tanpa polling setInterval 400 md. */
  window.addEventListener("resize", scheduleUiSync, { passive: true });
}
applyPiece();
initExport();
updateGainLabels();
paintHistory();
setBusy(false);
updateBatchUi();
updateSourceUi();
initFlowUi();
/* ===== Fase D: ketahanan mobile (v10.15.0). Hanya membaca flag sibuk yang sudah ada; tidak mengubah jalur proses. ===== */
var VPM = window.VPMobile;
var wake = VPM.createWakeLock({ nav: navigator, doc: document });
var notifier = VPM.createNotifier({
  doc: document, nav: navigator, storage: (function () { try { return localStorage; } catch (e) { return null; } })(),
  Notification: window.Notification,
  beep: function (ok) {
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!notifier.ac) notifier.ac = new AC();
    var ac = notifier.ac;
    function playTone() {
      var o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = ok ? 880 : 440; g.gain.value = 0.08; o.connect(g); g.connect(ac.destination);
      o.start(); o.stop(ac.currentTime + 0.18);
    }
    if (ac.state === "suspended" && typeof ac.resume === "function") {
      ac.resume().then(playTone).catch(function () {});
    } else {
      playTone();
    }
  }
});
function anyActive() { return !!(busy || batchBusy || exportBusy || videoExporting); }
function paintEta() {
  var el = $("etaNote"); if (!el) return;
  if (!(source && source.samples)) { el.textContent = ""; return; }
  var audioSec = source.samples / SR;
  var m = currentModel();
  var effT = String(effectiveThreads(m));
  var btag = rtfBackendTag(m);
  var pEst = lookupPersistedRtf(m.id, effT, btag);
  if (pEst) {
    var sec = pEst.rtf * audioSec;
    el.textContent = "Perkiraan waktu proses ±" + elapsedLabel(sec * 1000)
      + " (median RTF " + pEst.rtf.toFixed(2).replace(".", ",") + " dari " + pEst.runs + " proses tersimpan · "
      + m.label + " · " + (effectiveGpuFlag(m) === "1" && gpuSupport.state === "ok" ? "WebGPU" : "WASM")
      + "); ukuran hasil WAV sekitar " + mb(source.samples * 4) + ".";
    return;
  }
  var est = VPM.estimateTime(runLog, m.id, effT, audioSec);
  el.textContent = est ? VPM.estimateText(est, function (s) { return elapsedLabel(s * 1000); }, mb(source.samples * 4)) : "";
}
var phaseDWasActive = false;
function phaseDTick() {
  var a = anyActive();
  wake.sync(a);
  if (phaseDWasActive && !a) {
    var ok = !$("err").textContent && !stopFlag && !batchStop && !exportStop;
    notifier.complete(ok, source && source.name ? source.name + " selesai diproses." : "Proses selesai.");
  }
  phaseDWasActive = a;
  paintEta();
  if (typeof paintQuickSummary === "function") paintQuickSummary();
  if (typeof paintHeavyHint === "function") paintHeavyHint();
  var w = $("wakeNote"); if (w) w.textContent = wake.note();
}
/* v10.21.0: phaseDTick digerakkan oleh perubahan status (scheduleUiSync) dan visibilitychange, tanpa polling 1 dtk saat idle. */
document.addEventListener("visibilitychange", function () {
  if (!document.hidden) { notifier.restoreTitle(); wake.onVisible(anyActive()); scheduleUiSync(); }
});
(function () {
  var cb = $("notifyDone"); if (!cb) return;
  cb.checked = notifier.enabled;
  cb.onchange = function () {
    notifier.set(cb.checked).then(function () {
      var n = window.Notification, extra = n ? (n.permission === "granted" ? " Notifikasi sistem juga aktif." : (n.permission === "denied" ? " Notifikasi sistem ditolak browser; hanya getar, bunyi, dan judul tab." : "")) : " Notifikasi sistem tidak tersedia di browser ini.";
      $("notifyNote").textContent = cb.checked ? "Aktif: getar dan bunyi pendek saat proses selesai." + extra : "Bawaan mati. Judul tab tetap berubah saat selesai bila tab sedang di background.";
    });
  };
  if (cb.checked) $("notifyNote").textContent = "Aktif: getar dan bunyi pendek saat proses selesai.";
})();
VPM.setupMediaSession(navigator, window.MediaMetadata, $("player"), function () {
  return (source && source.name ? String(source.name).replace(/\.[^.]+$/, "") : "Hasil vokal") + " — vokal";
});
phaseDTick();

/* ===== Fase E: kenyamanan fitur (v10.16.0). Hanya lapisan UI/penjadwalan; jalur pemrosesan audio tidak diubah. ===== */
var VPC = window.VPConvenience;
function hasFiles(e) { var t = e.dataTransfer && e.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, "Files") >= 0; }
function wireDrop(el, handler) {
  if (!el) return;
  var depth = 0;
  el.addEventListener("dragenter", function (e) { if (!hasFiles(e)) return; e.preventDefault(); depth++; el.classList.add("dropping"); });
  el.addEventListener("dragover", function (e) { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
  el.addEventListener("dragleave", function () { depth = Math.max(0, depth - 1); if (!depth) el.classList.remove("dropping"); });
  el.addEventListener("drop", function (e) { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; el.classList.remove("dropping"); handler(e.dataTransfer.files); });
}
function dropNames(list) { return list.map(function (f) { return f.name; }).join(", "); }
function sourceFilesIn(files) {
  var c = VPC.classifyFiles(files);
  if (!c.accepted.length) { if (c.rejected.length) setWarn("Berkas dilewati (bukan audio/video): " + dropNames(c.rejected)); return; }
  if (busy || batchBusy) { setWarn("Tunggu proses yang sedang berjalan selesai sebelum mengganti sumber."); return; }
  var f = c.accepted[0];
  var after = function () {
    var note = [];
    if (c.accepted.length > 1) note.push("Hanya berkas pertama dipakai sebagai sumber; gunakan kartu Antrean batch untuk banyak berkas.");
    if (c.rejected.length) note.push("Dilewati (bukan audio/video): " + dropNames(c.rejected) + ".");
    if (note.length) appendWarn(note.join(" "));
  };
  Promise.resolve(isVideoFile(f) ? prepareLocalVideo(f) : importSourceFile(f, "perangkat")).then(after, after);
}
var activeSrcTab = "local";
function selectSourceTab(name) {
  var map = { local: ["srcTabLocal", "srcPanelLocal"], batch: ["srcTabBatch", "batchCard"] };
  if (!map[name]) name = "local";
  activeSrcTab = name;
  Object.keys(map).forEach(function (k) {
    var tab = $(map[k][0]), panel = $(map[k][1]), on = k === name;
    if (tab) { tab.setAttribute("aria-selected", on ? "true" : "false"); tab.tabIndex = on ? 0 : -1; }
    if (panel) panel.hidden = !on;
  });
  scheduleUiSync();
}
["srcTabLocal", "srcTabBatch"].forEach(function (id) {
  var btn = $(id);
  if (!btn) return;
  btn.onclick = function () { selectSourceTab(btn.getAttribute("data-src-tab")); };
  btn.addEventListener("keydown", function (ev) {
    var order = ["local", "batch"], idx = order.indexOf(btn.getAttribute("data-src-tab"));
    if (ev.key === "ArrowRight") { ev.preventDefault(); var n = order[(idx + 1) % 2]; selectSourceTab(n); $(n === "local" ? "srcTabLocal" : "srcTabBatch").focus(); }
    else if (ev.key === "ArrowLeft") { ev.preventDefault(); var p = order[(idx + 1) % 2]; selectSourceTab(p); $(p === "local" ? "srcTabLocal" : "srcTabBatch").focus(); }
  });
});
selectSourceTab("local");

function batchFilesIn(files) {
  var c = VPC.classifyFiles(files);
  if (c.rejected.length) $("batchStatus").textContent = "Dilewati (bukan audio/video): " + dropNames(c.rejected);
  if (c.accepted.length) { selectSourceTab("batch"); $("batchFiles").onchange({ target: { files: c.accepted, value: "" } }); }
}
wireDrop($("srcPanelLocal"), sourceFilesIn);
wireDrop($("batchCard"), batchFilesIn);
document.addEventListener("dragover", function (e) { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener("drop", function (e) { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener("paste", function (e) {
  var t = e.target, tag = t && t.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
  var r = VPC.extractPaste(e.clipboardData);
  if (r.files.length) { e.preventDefault(); sourceFilesIn(r.files); }
});

/* Preset buatan pengguna: hanya menyimpan/memilih model, thread, dan segmen yang sudah ada. Tersimpan di localStorage. */
var PRESETS_KEY = "musicremover-v1-presets";
var userPresets = [];
var presetEditMode = "create", presetEditingId = "";
function loadPresets() {
  try { userPresets = VPC.normalizePresets(JSON.parse(localStorage.getItem(PRESETS_KEY) || "[]")); } catch (e) { userPresets = []; }
}
function savePresets() {
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(userPresets)); return true; } catch (e) { return false; }
}
function modelIndexById(id) { for (var i = 0; i < MODELS.length; i++) if (MODELS[i].id === id) return i; return -1; }
function presetById(id) { for (var i = 0; i < userPresets.length; i++) if (userPresets[i].id === id) return userPresets[i]; return null; }
function presetSelState() {
  return {
    model: currentModel().id,
    threads: threadEl.value,
    piece: $("pcsel").value,
    custom: $("pccustom").value,
    webgpu: (gpuEl && gpuEl.checked) ? "1" : "0",
    spPipe: spPipePref ? "1" : "0",
    spDepth: spDepthEl ? String(spDepthEl.value) : "3",
    uvrPipe: uvrPipePref ? "1" : "0",
    uvrDepth: uvrDepthEl ? String(uvrDepthEl.value) : "2"
  };
}
var presetDelTimer = 0;
function disarmPresetDelete() {
  if (presetDelTimer) { clearTimeout(presetDelTimer); presetDelTimer = 0; }
  var b = $("presetDelete");
  if (b) { b.dataset.armed = "0"; b.textContent = "Hapus"; b.classList.remove("danger-armed"); }
}
function fillPresetSel(selectId) {
  var sel = $("presetSel");
  sel.replaceChildren();
  var o0 = document.createElement("option"); o0.value = ""; o0.textContent = userPresets.length ? "Manual (tanpa preset)" : "Belum ada preset"; sel.appendChild(o0);
  userPresets.forEach(function (p) { var o = document.createElement("option"); o.value = p.id; o.textContent = p.name; sel.appendChild(o); });
  sel.value = selectId || "";
  if (sel.value !== (selectId || "")) sel.value = "";
}
function paintPreset() {
  var sel = $("presetSel"), locked = anyActive();
  var cur = presetById(sel.value);
  var st = presetSelState();
  var keep = cur && VPC.presetMatch([cur], st) ? cur.id : VPC.presetMatch(userPresets, st);
  if (sel.value !== keep) sel.value = keep;
  var active = presetById(sel.value);
  sel.disabled = locked || !userPresets.length;
  $("presetSave").disabled = locked;
  if ($("presetEdit")) $("presetEdit").disabled = locked || !active;
  $("presetDelete").disabled = locked || !active;
  setPill($("presetStateBadge"), active ? ("Preset: " + active.name) : "Manual", active ? "ready" : "");
  if (locked || !active) disarmPresetDelete();
  if ($("presetNote").dataset.hold === "1") { $("presetNote").dataset.hold = "0"; return; }
  $("presetNote").textContent = VPC.presetText(active, currentModel().label, selectedText($("pcsel")), userPresets.length, activePerfSummaryText());
}
function presetMsg(text) { $("presetNote").textContent = text; $("presetNote").dataset.hold = "1"; }
function applyPreset(id) {
  if (anyActive()) return;
  var p = presetById(id);
  if (!p) { paintPreset(); return; }
  var mi = modelIndexById(p.model);
  var okPiece = Array.prototype.some.call($("pcsel").options, function (o) { return o.value === p.piece; });
  var okThread = Array.prototype.some.call(threadEl.options, function (o) { return o.value === p.threads; });
  if (mi < 0 || !okPiece) { presetMsg("Preset " + p.name + " memakai pilihan yang tidak tersedia lagi di perangkat ini."); paintPreset(); return; }
  disarmPresetDelete();
  modelEl.selectedIndex = mi; modelEl.onchange();
  if (okThread) { threadEl.value = p.threads; threadEl.onchange(); }
  $("pcsel").value = p.piece; $("pcsel").onchange();
  if (p.piece === "custom" && p.custom != null) { $("pccustom").value = p.custom; $("pccustom").dispatchEvent(new Event("input", { bubbles: true })); }
  if (p.webgpu != null && gpuEl && !gpuEl.disabled) {
    var wantGpu = p.webgpu === "1";
    if (gpuEl.checked !== wantGpu) { gpuEl.checked = wantGpu; gpuEl.onchange(); }
  }
  if (p.spPipe != null) spPipePref = p.spPipe === "1";
  if (p.spDepth != null && ["2", "3"].indexOf(p.spDepth) >= 0 && spDepthEl) spDepthEl.value = p.spDepth;
  if (p.uvrPipe != null) uvrPipePref = p.uvrPipe === "1";
  if (p.uvrDepth != null && ["2", "3"].indexOf(p.uvrDepth) >= 0 && uvrDepthEl) uvrDepthEl.value = p.uvrDepth;
  syncPipeUi();
  saveProcessSettings();
  if (typeof paintQuickSummary === "function") paintQuickSummary();
  if (typeof paintHeavyHint === "function") paintHeavyHint();
  if (typeof paintEta === "function") paintEta();
  fillPresetSel(id);
  paintPreset();
}
function closePresetName() { $("presetNameBox").hidden = true; }
function focusAfterPresetCancel() {
  var ed = $("presetEdit");
  if (presetEditMode === "edit" && ed && !ed.disabled) ed.focus();
  else $("presetSave").focus();
}
$("presetSel").onchange = function () { applyPreset($("presetSel").value); };
$("presetSave").onclick = function () {
  if (anyActive()) return;
  disarmPresetDelete();
  presetEditMode = "create";
  presetEditingId = "";
  if ($("presetBoxTitle")) $("presetBoxTitle").textContent = "Nama preset baru";
  $("presetName").value = "";
  $("presetNameBox").hidden = false; $("presetName").focus();
};
if ($("presetEdit")) $("presetEdit").onclick = function () {
  if (anyActive()) return;
  var cur = presetById($("presetSel").value);
  if (!cur) return;
  disarmPresetDelete();
  presetEditMode = "edit";
  presetEditingId = cur.id;
  if ($("presetBoxTitle")) $("presetBoxTitle").textContent = "Ubah nama & simpan setelan ke preset ini";
  $("presetName").value = cur.name;
  $("presetNameBox").hidden = false; $("presetName").focus();
};
function commitPresetName() {
  if (anyActive()) { closePresetName(); return; }
  var name = VPC.cleanPresetName($("presetName").value);
  if (!name) { presetMsg("Isi nama preset dulu."); $("presetName").focus(); return; }
  var st = presetSelState();
  var payload = {
    name: name, model: st.model, threads: st.threads, piece: st.piece, custom: st.custom,
    webgpu: st.webgpu, spPipe: st.spPipe, spDepth: st.spDepth, uvrPipe: st.uvrPipe, uvrDepth: st.uvrDepth
  };
  var r;
  if (presetEditMode === "edit" && presetEditingId && typeof VPC.updatePresetById === "function") {
    r = VPC.updatePresetById(userPresets, presetEditingId, payload);
    if (r.status === "conflict") { presetMsg("Nama preset '" + name + "' sudah dipakai preset lain. Gunakan nama berbeda."); $("presetName").focus(); return; }
    if (r.status === "missing") r = VPC.upsertPreset(userPresets, payload);
  } else {
    r = VPC.upsertPreset(userPresets, payload);
  }
  if (r.status === "full") { presetMsg("Preset sudah penuh (maksimal " + VPC.PRESET_MAX + "). Hapus salah satu dulu."); return; }
  userPresets = r.list;
  if (!savePresets()) { presetMsg("Preset dipakai untuk sesi ini, tetapi browser menolak menyimpannya (penyimpanan penuh atau mode privat)."); }
  else presetMsg(r.status === "updated" ? "Preset " + name + " diperbarui." : "Preset " + name + " tersimpan.");
  closePresetName();
  fillPresetSel(r.item.id);
  paintPreset();
}
$("presetNameYes").onclick = commitPresetName;
$("presetNameNo").onclick = function () { closePresetName(); focusAfterPresetCancel(); };
$("presetName").addEventListener("keydown", function (e) {
  if (e.key === "Enter") { e.preventDefault(); commitPresetName(); }
  else if (e.key === "Escape") { closePresetName(); focusAfterPresetCancel(); }
});
$("presetDelete").onclick = function () {
  if (anyActive()) return;
  var p = presetById($("presetSel").value);
  if (!p) { disarmPresetDelete(); return; }
  var b = $("presetDelete");
  if (b.dataset.armed !== "1") {
    b.dataset.armed = "1";
    b.textContent = "Yakin hapus?";
    b.classList.add("danger-armed");
    presetMsg("Ketuk 'Yakin hapus?' sekali lagi dalam 4 detik untuk menghapus preset " + p.name + ".");
    if (presetDelTimer) clearTimeout(presetDelTimer);
    presetDelTimer = setTimeout(function () { disarmPresetDelete(); paintPreset(); }, 4000);
    return;
  }
  disarmPresetDelete();
  userPresets = VPC.removePreset(userPresets, p.id);
  savePresets();
  presetMsg("Preset " + p.name + " dihapus.");
  fillPresetSel("");
  paintPreset();
};
loadPresets();
fillPresetSel(VPC.presetMatch(userPresets, presetSelState()));
paintPreset();
if (typeof paintQuickSummary === "function") paintQuickSummary();
if (typeof paintHeavyHint === "function") paintHeavyHint();
[modelEl, threadEl, $("pcsel"), $("pccustom")].forEach(function (el) {
  el.addEventListener("change", function () {
    disarmPresetDelete();
    paintPreset();
    if (typeof paintQuickSummary === "function") paintQuickSummary();
    if (typeof paintHeavyHint === "function") paintHeavyHint();
    if (typeof paintEta === "function") paintEta();
  });
});
$("pccustom").addEventListener("input", function () {
  paintPreset();
  if (typeof paintQuickSummary === "function") paintQuickSummary();
  if (typeof paintHeavyHint === "function") paintHeavyHint();
});

/* Pemutar hasil: putar berurutan, ulang bagian, kecepatan. */
var player = $("player"), curRecIdx = -1, abMode = "vocal", abOrigUrl = "", abOrigFile = null, abVocalRec = null, abSwitchToken = 0;
VPC.RATES.forEach(function (r) { var o = document.createElement("option"); o.value = String(r); o.textContent = String(r).replace(".", ",") + "×"; $("playRate").appendChild(o); });
$("playRate").value = "1";
function applyRate() { var r = VPC.cleanRate($("playRate").value); player.defaultPlaybackRate = r; player.playbackRate = r; }
$("playRate").onchange = applyRate;
var basePlayRec = playRec;
playRec = async function (rec) { abSwitchToken++; curRecIdx = pieces.indexOf(rec); abMode = "vocal"; abVocalRec = rec; await basePlayRec(rec); applyRate(); paintAb(); };
player.addEventListener("ended", function () {
  if (abMode !== "vocal") return;
  var n = VPC.nextPlayback(pieces.length, curRecIdx, { loop: $("playLoop").checked, autoNext: $("playNext").checked });
  if (n.action === "replay") { player.currentTime = 0; var rp = player.play(); if (rp && rp.catch) rp.catch(function () {}); }
  else if (n.action === "play" && pieces[n.index]) playRec(pieces[n.index]);
});

/* A/B asli vs vokal pada garis waktu berkas yang sama (v10.23.0: anti-race token, cache blob vokal aktif, indikator waktu). */
function abAvailable() { return !!(source && source.file && pieces.length); }
function revokeAbOrigUrl() {
  if (abOrigUrl) { try { URL.revokeObjectURL(abOrigUrl); } catch (e) {} abOrigUrl = ""; }
  abOrigFile = null;
  abVocalRec = null;
  if (abMode === "orig") abMode = "vocal";
}
function ensureOrigUrl() {
  if (abOrigFile !== source.file) {
    if (abOrigUrl) URL.revokeObjectURL(abOrigUrl);
    abOrigFile = source.file;
    var srcBlob = source.file;
    if (srcBlob && !srcBlob.type && /\.flac$/i.test(String(srcBlob.name || ""))) {
      srcBlob = new Blob([srcBlob], { type: "audio/flac" });
    }
    abOrigUrl = URL.createObjectURL(srcBlob);
  }
  return abOrigUrl;
}
function currentAbs() {
  if (abMode === "orig" || abMode === "preview") return player.currentTime;
  return VPC.absoluteTime(pieces[curRecIdx], player.currentTime);
}
function updateAbTimeNote() {
  var note = $("abNote");
  var badge = $("abModeBadge");
  if (badge) {
    if (abMode === "orig") setPill(badge, "Audio Asli", "cached");
    else if (abMode === "preview") setPill(badge, "Preview Ekspor · 30 dtk", "busy");
    else setPill(badge, pieces[curRecIdx] ? ("Hasil Vokal · Bag. " + pieces[curRecIdx].n) : "Hasil Vokal", "ready");
  }
  if (!note) return;
  if (!abAvailable() || !player.getAttribute("src")) {
    note.textContent = "Perbandingan A/B memindahkan posisi waktu yang sama antara berkas asli dan hasil vokal.";
    return;
  }
  var abs = Math.max(0, isFinite(currentAbs()) ? currentAbs() : 0);
  var totalSec = (source && source.samples) ? (source.samples / SR) : 0;
  var modeLabel = abMode === "orig"
    ? "Mode aktif: Audio asli"
    : (abMode === "preview"
      ? "Mode aktif: Preview ekspor (30 detik)"
      : ("Mode aktif: Hasil vokal" + (pieces[curRecIdx] ? (" (Bagian " + pieces[curRecIdx].n + ")") : "")));
  var posLabel = " · Posisi " + clock(abs) + (totalSec > 0 ? (" / " + clock(totalSec)) : "");
  var playState = player.paused ? " · Jeda" : " · Diputar";
  note.textContent = modeLabel + posLabel + playState + ".";
}
var abOrigErrHandler = null;
function clearAbOrigErr() {
  if (abOrigErrHandler) { player.removeEventListener("error", abOrigErrHandler); abOrigErrHandler = null; }
}
function showAbHint(msg) {
  if ($("abNote")) $("abNote").textContent = msg;
  setStatus(msg);
}
function seekWhenReady(t, play, token, alreadyStartedPlay) {
  var go = function () {
    if (token !== abSwitchToken) return;
    if (isFinite(t) && t > 0) {
      var target = isFinite(player.duration) && player.duration > 0 ? Math.min(t, Math.max(0, player.duration - 0.05)) : t;
      try { player.currentTime = target; } catch (e) {}
    }
    applyRate();
    updateAbTimeNote();
    if (play && !alreadyStartedPlay && player.paused) {
      var pr = player.play();
      if (pr && pr.catch) pr.catch(function (e) {
        if (token !== abSwitchToken) return;
        if (isPlayGestureErr(e)) showAbHint("Audio siap di pemutar. Ketuk tombol Play pada pemutar di atas jika browser menahan putar otomatis.");
      });
    }
  };
  if (player.readyState >= 1) go();
  else player.addEventListener("loadedmetadata", go, { once: true });
}
var abVocalFallbackHandler = null;
function clearAbVocalFallback() {
  if (abVocalFallbackHandler) { player.removeEventListener("error", abVocalFallbackHandler); abVocalFallbackHandler = null; }
}
function attachVocalStreamFallback(rec, token, offsetSec, shouldPlay) {
  clearAbVocalFallback();
  abVocalFallbackHandler = async function () {
    abVocalFallbackHandler = null;
    if (token !== abSwitchToken || abMode !== "vocal") return;
    swOpfsStreamReady = false;
    try {
      var blob = await playableBlob(rec);
      if (token !== abSwitchToken || abMode !== "vocal") return;
      revokeAudioUrl();
      audioUrl = URL.createObjectURL(blob);
      abVocalRec = rec;
      player.src = audioUrl;
      player.load();
      seekWhenReady(offsetSec, shouldPlay, token, false);
    } catch (e) {
      if (token === abSwitchToken) setErr(e);
    }
  };
  player.addEventListener("error", abVocalFallbackHandler, { once: true });
}
async function preloadVocalPlayer(rec) {
  if (!rec || !abAvailable()) return;
  if (player.getAttribute("src") && !player.paused) return;
  var token = ++abSwitchToken;
  try {
    var idx = pieces.indexOf(rec);
    if (!swOpfsStreamReady && navigator.serviceWorker && navigator.serviceWorker.controller) {
      await probeSwOpfsStream();
      if (token !== abSwitchToken || pieces.indexOf(rec) < 0) return;
    }
    var streamUrl = opfsStreamUrlFor(rec);
    if (streamUrl) {
      revokeAudioUrl();
      audioUrl = streamUrl;
    } else {
      var blob = await playableBlob(rec);
      if (token !== abSwitchToken || pieces.indexOf(rec) < 0) return;
      revokeAudioUrl();
      audioUrl = URL.createObjectURL(blob);
    }
    abVocalRec = rec;
    curRecIdx = idx >= 0 ? idx : 0;
    abMode = "vocal";
    clearAbOrigErr();
    clearAbVocalFallback();
    if (streamUrl) attachVocalStreamFallback(rec, token, 0, false);
    player.src = audioUrl;
    player.load();
    applyRate();
    paintAb();
  } catch (e) {}
}
function startPlaySync(token) {
  applyRate();
  try {
    var pr = player.play();
    if (pr && pr.catch) {
      pr.catch(function (e) {
        if (token !== abSwitchToken) return;
        if (isPlayGestureErr(e)) { setErr(null); showAbHint("Audio siap di pemutar. Ketuk tombol Play pada pemutar di atas jika browser menahan putar otomatis."); }
        else setErr(e);
      });
    }
    return true;
  } catch (e) {
    if (isPlayGestureErr(e)) { setErr(null); showAbHint("Audio siap di pemutar. Ketuk tombol Play pada pemutar di atas jika browser menahan putar otomatis."); }
    else setErr(e);
    return false;
  }
}
async function abSwitch(to) {
  if (!abAvailable()) return;
  var token = ++abSwitchToken;
  if (abMode === to && player.getAttribute("src")) {
    if (player.paused) {
      startPlaySync(token);
    }
    paintAb();
    return;
  }
  try {
    var abs = player.getAttribute("src") ? currentAbs() : 0;
    var wasPlaying = !player.paused || !player.getAttribute("src");
    clearAbOrigErr();
    clearAbVocalFallback();
    player.pause();
    if (to === "orig") {
      abMode = "orig";
      var origUrl = "";
      var origReadySync = false;
      if (abOrigFile === source.file && abOrigUrl) {
        origUrl = abOrigUrl;
        origReadySync = true;
      } else if (source && typeof source.extractPlayableAudio === "function" && /\.(mkv|mka|webm)$/i.test(String(source.name || ""))) {
        if ($("abNote")) $("abNote").textContent = "Menyiapkan audio asli dari berkas MKV/WebM…";
        var extracted = await source.extractPlayableAudio(Exporter && Exporter.muxM4A);
        if (token !== abSwitchToken) return;
        if (extracted) {
          if (abOrigUrl) URL.revokeObjectURL(abOrigUrl);
          abOrigFile = source.file;
          abOrigUrl = URL.createObjectURL(extracted);
          origUrl = abOrigUrl;
        } else {
          origUrl = ensureOrigUrl();
        }
      } else {
        origUrl = ensureOrigUrl();
        origReadySync = true;
      }
      player.src = origUrl;
      abOrigErrHandler = function () {
        if (token !== abSwitchToken) return;
        setErr(null);
        showAbHint("Browser tidak dapat memutar langsung audio asli format ini; pemutaran Hasil Vokal dan Ekspor tetap normal.");
      };
      player.addEventListener("error", abOrigErrHandler, { once: true });
      player.load();
      var startedOrig = (wasPlaying && origReadySync) ? startPlaySync(token) : false;
      seekWhenReady(abs, wasPlaying, token, startedOrig);
    } else {
      var loc = VPC.locatePiece(pieces, abs), rec = pieces[loc.index];
      curRecIdx = loc.index; abMode = "vocal";
      var streamUrl = opfsStreamUrlFor(rec);
      var readySync = false;
      if (streamUrl) {
        if (audioUrl !== streamUrl) {
          revokeAudioUrl();
          audioUrl = streamUrl;
        }
        abVocalRec = rec;
        readySync = true;
        attachVocalStreamFallback(rec, token, loc.offset, wasPlaying);
      } else if (abVocalRec === rec && audioUrl) {
        readySync = true;
      } else {
        if ($("abNote")) $("abNote").textContent = "Menyiapkan audio hasil vokal…";
        var blob = await playableBlob(rec);
        if (token !== abSwitchToken) return;
        revokeAudioUrl();
        audioUrl = URL.createObjectURL(blob);
        abVocalRec = rec;
      }
      player.src = audioUrl;
      player.load();
      var startedVocal = (wasPlaying && readySync) ? startPlaySync(token) : false;
      seekWhenReady(loc.offset, wasPlaying, token, startedVocal);
    }
    setErr(null);
  } catch (e) {
    if (token !== abSwitchToken) return;
    if (isPlayGestureErr(e)) { setErr(null); showAbHint("Audio siap di pemutar. Ketuk tombol Play pada pemutar di atas jika browser menahan putar otomatis."); }
    else setErr(e);
  }
  paintAb();
}
["timeupdate", "seeked", "play", "pause"].forEach(function (evName) {
  player.addEventListener(evName, updateAbTimeNote);
});
function paintAb() {
  if (abOrigFile && abOrigFile !== (source && source.file)) { revokeAbOrigUrl(); }
  var ok = abAvailable();
  $("abOrig").disabled = !ok; $("abVocal").disabled = !ok;
  $("abOrig").setAttribute("aria-pressed", String(abMode === "orig")); $("abVocal").setAttribute("aria-pressed", String(abMode === "vocal"));
  updateAbTimeNote();
}
$("abOrig").onclick = function () { abSwitch("orig"); };
$("abVocal").onclick = function () { abSwitch("vocal"); };

/* Lightweight read/seek bridge for Waveform Deck multi-chunk seeking (does not alter A/B or playback handlers). */
window.VPStudioHost = {
  getTimelineState: function () {
    var totalSec = (source && source.samples) ? (source.samples / SR) : (isFinite(player.duration) && player.duration > 0 ? player.duration : 0);
    var curAbs = isFinite(currentAbs()) ? Math.max(0, currentAbs()) : 0;
    return {
      currentAbs: curAbs,
      totalSec: totalSec,
      abMode: abMode,
      isPlaying: !player.paused && !player.ended,
      hasMultiChunk: pieces.length > 1
    };
  },
  playPiece: function (idx) {
    var rec = pieces[idx] || pieces[0];
    if (!rec) return false;
    playRec(rec);
    return true;
  },
  seekToAbsolute: function (absSec) {
    absSec = Math.max(0, Number(absSec) || 0);
    if (!player.getAttribute("src")) return false;
    if (abMode === "orig" || abMode === "preview" || pieces.length <= 1) {
      if (isFinite(player.duration) && player.duration > 0) {
        player.currentTime = Math.min(absSec, Math.max(0, player.duration - 0.05));
      } else {
        player.currentTime = absSec;
      }
      updateAbTimeNote();
      return true;
    }
    var loc = VPC.locatePiece(pieces, absSec);
    if (!loc || !pieces[loc.index]) return false;
    if (loc.index === curRecIdx) {
      player.currentTime = Math.max(0, loc.offset);
      updateAbTimeNote();
      return true;
    }
    var wasPlaying = !player.paused && !player.ended;
    var token = ++abSwitchToken;
    playRec(pieces[loc.index]).then(function () {
      if (token !== abSwitchToken) return;
      seekWhenReady(loc.offset, wasPlaying, token);
      if (!wasPlaying) { try { player.pause(); } catch (e) {} }
    }).catch(function () {});
    return true;
  }
};

/* Antrean batch: unduh ulang ZIP terakhir (hanya selama halaman belum dimuat ulang). */
var lastBatchZip = null, baseDownloadBlob = downloadBlob;
downloadBlob = function (blob, name) {
  if (/^MusicRemover-Batch-/.test(String(name))) { lastBatchZip = { blob: blob, name: name }; if (typeof syncAuxUi === "function") syncAuxUi(); }
  return baseDownloadBlob(blob, name);
};
$("batchRedownload").onclick = function () { if (lastBatchZip && !batchBusy) baseDownloadBlob(lastBatchZip.blob, lastBatchZip.name); };
function syncAuxUi() {
  var br = $("batchRedownload");
  if (br) br.disabled = batchBusy || !lastBatchZip;
  paintPreset();
  paintAb();
}
$("batchStart").addEventListener("click", function () { lastBatchZip = null; $("batchSummary").textContent = ""; syncAuxUi(); });
$("batchClear").addEventListener("click", function () { lastBatchZip = null; syncAuxUi(); });
syncAuxUi();

/* ===== Fase F: tema dan aksesibilitas (v10.17.0). Hanya lapisan tampilan; jalur pemrosesan audio tidak diubah. ===== */
(function () {
  var sel = $("themePref"), note = $("themeNote"), T = window.VPTheme;
  if (!sel || !note || !T) return;
  function paint(st) { sel.value = st.pref; note.textContent = T.describe(st.pref, st.resolved); }
  paint(T.state());
  sel.addEventListener("change", function () { T.set(sel.value); });
  T.onChange(paint);
})();

(function () {
  var I = window.MRI18n;
  if (!I) return;
  var btn = $("topbarLang"), sel = $("langPref");
  if (btn) btn.addEventListener("click", function () { I.toggleLang(); });
  if (sel) sel.addEventListener("change", function () { I.setLang(sel.value); });
  I.applyDom();
})();

initHistoryUi();
})();
