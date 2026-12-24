/* Music Remover v1.0.0 — Studio Shell, Waveform Deck, Inspector Controls & Media Library Controller.
 * Pure UI & orchestration layer; does not modify DSP, ONNX, Worker, or client-side export pipelines. */
(function (root) {
  "use strict";

  var doc = root.document;
  if (!doc) return;

  function $(id) { return doc.getElementById(id); }
  function fmtSec(sec) {
    var s = Math.max(0, Number(sec) || 0);
    var m = Math.floor(s / 60), r = Math.floor(s % 60);
    return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
  }
  function fmtBytes(b) {
    var n = Number(b);
    if (!Number.isFinite(n) || n < 0) return "—";
    var u = ["B", "KB", "MB", "GB"], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i ? n.toFixed(1) : String(Math.round(n))) + " " + u[i];
  }
  function isMobileDevice() {
    var ua = (root.navigator && root.navigator.userAgent) || "";
    var touchMac = (root.navigator && root.navigator.platform === "MacIntel" && (root.navigator.maxTouchPoints || 0) > 1);
    return /iPhone|iPad|iPod|Android|Mobile/i.test(ua) || touchMac;
  }
  function pauseMediaIn(el) {
    if (!el || !el.querySelectorAll) return;
    /* Pause master video/audio elements; companion audio (#vviewAudio)
       stops automatically through its master video's pause binding. */
    var coord = root.VPMediaCoordinator;
    Array.prototype.forEach.call(el.querySelectorAll("video, audio"), function (m) {
      if (coord && typeof coord.isCompanionElement === "function" && coord.isCompanionElement(m)) return;
      try { if (!m.paused) m.pause(); } catch (e) {}
    });
  }

  function extractPeaksFromFloat32(samples, bars, outPeaks) {
    bars = bars || 96;
    if (!samples || !samples.length) return null;
    var n = samples.length;
    var peaks = (outPeaks instanceof Float32Array && outPeaks.length === bars) ? outPeaks : new Float32Array(bars);
    var maxP = 0.001;
    for (var i = 0; i < bars; i++) {
      var start = Math.floor((i * n) / bars);
      var end = Math.min(n, Math.max(start + 1, Math.floor(((i + 1) * n) / bars)));
      var lo = 0, hi = 0;
      for (var j = start; j < end; j++) {
        var v = samples[j];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      var peak = -lo > hi ? -lo : hi;
      peaks[i] = peak;
      if (peak > maxP) maxP = peak;
    }
    for (var k = 0; k < bars; k++) peaks[k] = peaks[k] / maxP;
    return peaks;
  }

  async function extractPeaksChunked(samples, bars, isCancelled, outPeaks) {
    bars = bars || 96;
    if (!samples || !samples.length) return null;
    var n = samples.length;
    if (n <= 2000000) return extractPeaksFromFloat32(samples, bars, outPeaks);
    var peaks = (outPeaks instanceof Float32Array && outPeaks.length === bars) ? outPeaks : new Float32Array(bars);
    var maxP = 0.001;
    var sliceStartMs = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    var CHUNK = 1500000;
    for (var i = 0; i < bars; i++) {
      if (isCancelled && isCancelled()) return null;
      var start = Math.floor((i * n) / bars);
      var end = Math.min(n, Math.max(start + 1, Math.floor(((i + 1) * n) / bars)));
      var lo = 0, hi = 0;
      for (var pos = start; pos < end; pos += CHUNK) {
        if (isCancelled && isCancelled()) return null;
        var chunkEnd = Math.min(end, pos + CHUNK);
        for (var j = pos; j < chunkEnd; j++) {
          var v = samples[j];
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        var nowMs = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        if (nowMs - sliceStartMs >= 10 && chunkEnd < end) {
          await new Promise(function (r) { setTimeout(r, 0); });
          sliceStartMs = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
        }
      }
      var peak = -lo > hi ? -lo : hi;
      peaks[i] = peak;
      if (peak > maxP) maxP = peak;
      var nowBarMs = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      if (nowBarMs - sliceStartMs >= 10 && i + 1 < bars) {
        await new Promise(function (r) { setTimeout(r, 0); });
        sliceStartMs = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      }
    }
    if (isCancelled && isCancelled()) return null;
    for (var k = 0; k < bars; k++) peaks[k] = peaks[k] / maxP;
    return peaks;
  }

  function boot() {
    var vocalView = $("vocalView");
    var libraryView = $("libraryView");
    var topbarTitle = $("studioViewTitle");
    var actionBar = $("actionBar");
    var activeWorkspace = "vocal";
    var actionWasHidden = actionBar ? actionBar.hidden : false;

    /* ---------- 0. Register Independent Master Media Players for Exclusive Playback ---------- */
    if (root.VPMediaCoordinator && root.VPMediaCoordinator.shared) {
      var mc = root.VPMediaCoordinator.shared;
      ["player", "vview"].forEach(function (id) {
        var el = $(id);
        if (el) mc.register(el);
      });
    }

    /* ---------- 1. Workspace Navigation (Vocal Studio / Media Library) ---------- */
    function setNavActive(name) {
      Array.prototype.forEach.call(doc.querySelectorAll("[data-ws-nav]"), function (el) {
        var match = el.getAttribute("data-ws-nav") === name;
        el.classList.toggle("is-active", match);
        if (match) el.setAttribute("aria-current", "page");
        else el.removeAttribute("aria-current");
      });
    }

    function switchWorkspace(name, updateHash) {
      if (name !== "vocal" && name !== "library") name = "vocal";
      if (activeWorkspace === "vocal" && name !== "vocal") pauseMediaIn(vocalView);
      if (activeWorkspace === "library" && name !== "library") pauseMediaIn(libraryView);

      activeWorkspace = name;
      if (vocalView) vocalView.hidden = name !== "vocal";
      if (libraryView) libraryView.hidden = name !== "library";

      if (actionBar) {
        if (name === "vocal") actionBar.hidden = actionWasHidden;
        else { actionWasHidden = actionBar.hidden; actionBar.hidden = true; }
      }

      setNavActive(name);
      if (topbarTitle) topbarTitle.textContent = name === "vocal" ? "Vocal Studio" : "Media Library";
      if (name === "library") renderLibrary();

      if (updateHash !== false) {
        try {
          var targetHash = name === "vocal" ? "" : "#library";
          if (root.history && root.history.replaceState) {
            root.history.replaceState(null, "", root.location.pathname + root.location.search + targetHash);
          }
        } catch (e) {}
      }

      var targetEl = name === "vocal" ? vocalView : libraryView;
      if (targetEl) targetEl.focus({ preventScroll: true });
    }

    Array.prototype.forEach.call(doc.querySelectorAll("[data-ws-nav]"), function (btn) {
      btn.addEventListener("click", function (ev) {
        var ws = btn.getAttribute("data-ws-nav");
                ev.preventDefault();
        switchWorkspace(ws, true);
      });
    });

    /* Topbar & Sidebar utility shortcuts */
    var quickGuide = $("topbarGuide"), navGuide = $("navGuide");
    if (quickGuide && navGuide) quickGuide.addEventListener("click", function () { navGuide.click(); });
    var quickSettings = $("topbarSettings"), navSettings = $("navSettings");
    if (quickSettings && navSettings) quickSettings.addEventListener("click", function () { navSettings.click(); });
    var quickPerf = $("topbarPerf"), openPerfTab = $("openPerfTab"), sidePerf = $("sidePerfBtn");
    if (quickPerf && openPerfTab) quickPerf.addEventListener("click", function () { openPerfTab.click(); });
    if (sidePerf && openPerfTab) sidePerf.addEventListener("click", function () { openPerfTab.click(); });

    /* Quick Theme Toggle in Topbar */
    var themeBtn = $("topbarTheme");
    function syncThemeBtn() {
      if (!themeBtn || !root.VPTheme) return;
      var st = root.VPTheme.state();
      var isDark = st.resolved === "dark";
      var names = root.VPTheme.NAMES || { light: "Terang (Liquid Glass)", dark: "Gelap (Midnight Glass)" };
      var curName = isDark ? names.dark : names.light;
      var nextName = isDark ? names.light : names.dark;
      themeBtn.setAttribute("aria-label", "Ganti ke tema " + nextName);
      themeBtn.title = "Tema: " + curName + " (klik untuk " + nextName + ")";
      var lbl = themeBtn.querySelector("span");
      if (lbl) lbl.textContent = isDark ? "Midnight" : "Glass";
    }
    if (themeBtn && root.VPTheme) {
      syncThemeBtn();
      themeBtn.addEventListener("click", function () {
        var cur = root.VPTheme.state().resolved;
        root.VPTheme.set(cur === "dark" ? "light" : "dark");
        syncThemeBtn();
      });
      root.VPTheme.onChange(syncThemeBtn);
    }

    /* ---------- 2. Mobile Sub-Tabs for Vocal Studio (Stage / Model / Ekspor) ---------- */
    var vocalWs = $("vocalWorkspace");
    var subTabBtns = doc.querySelectorAll("#vocalSubtabs [data-mobile-pane]");
    function setMobilePane(pane) {
      if (!vocalWs) return;
      vocalWs.setAttribute("data-mobile-pane", pane);
      Array.prototype.forEach.call(subTabBtns, function (b) {
        b.setAttribute("aria-selected", String(b.getAttribute("data-mobile-pane") === pane));
      });
    }
    Array.prototype.forEach.call(subTabBtns, function (b) {
      b.addEventListener("click", function () {
        setMobilePane(b.getAttribute("data-mobile-pane"));
      });
    });

    /* ---------- 3. Results & Export Tabbed Dock ---------- */
    var dockTabs = doc.querySelectorAll("#studioDockTabs [data-dock-panel]");
    var dockPanels = {
      result: $("resultCard"),
      export: $("exportCard"),
      video: $("vcard")
    };
    var activeDock = "result";

    function syncDockVisibility() {
      var dock = $("studioDock");
      if (!dock) return;
      var hasResult = dockPanels.result && !dockPanels.result.hidden;
      var hasExport = dockPanels.export && !dockPanels.export.hidden;
      var hasVideo = dockPanels.video && !dockPanels.video.hidden;
      var anyOpen = hasResult || hasExport || hasVideo;
      dock.hidden = !anyOpen;
      if (!anyOpen) return;

      if (activeDock === "result" && !hasResult) activeDock = hasVideo ? "video" : "export";
      if (activeDock === "export" && !hasExport) activeDock = hasResult ? "result" : "video";
      if (activeDock === "video" && !hasVideo) activeDock = hasResult ? "result" : "export";

      Array.prototype.forEach.call(dockTabs, function (btn) {
        var key = btn.getAttribute("data-dock-panel");
        var available = (key === "result" && hasResult) || (key === "export" && hasExport) || (key === "video" && hasVideo);
        btn.disabled = !available;
        btn.setAttribute("aria-selected", String(key === activeDock));
      });

      Object.keys(dockPanels).forEach(function (k) {
        var el = dockPanels[k];
        if (!el) return;
        el.style.display = (k === activeDock && !el.hidden) ? "" : "none";
      });
    }

    Array.prototype.forEach.call(dockTabs, function (btn) {
      btn.addEventListener("click", function () {
        if (btn.disabled) return;
        activeDock = btn.getAttribute("data-dock-panel");
        syncDockVisibility();
      });
    });

    if (typeof MutationObserver === "function") {
      var dockObserver = new MutationObserver(function () {
        syncDockVisibility();
      });
      Object.keys(dockPanels).forEach(function (k) {
        if (dockPanels[k]) dockObserver.observe(dockPanels[k], { attributes: true, attributeFilter: ["hidden"] });
      });
    }
    syncDockVisibility();

    /* Centralized "View Results" navigation helper (mobile pane + dock tab + post-layout scroll) */
    function openResultsPanel(opts) {
      opts = opts || {};
      var wantPanel = opts.panel || "result";
      if (activeWorkspace !== "vocal") switchWorkspace("vocal", false);
      setMobilePane("export");

      var targetCard = dockPanels[wantPanel];
      if (!targetCard || targetCard.hidden) {
        if (dockPanels.result && !dockPanels.result.hidden) { wantPanel = "result"; targetCard = dockPanels.result; }
        else if (dockPanels.export && !dockPanels.export.hidden) { wantPanel = "export"; targetCard = dockPanels.export; }
        else if (dockPanels.video && !dockPanels.video.hidden) { wantPanel = "video"; targetCard = dockPanels.video; }
      }
      activeDock = wantPanel;
      syncDockVisibility();

      if (opts.scroll === false) return targetCard || $("studioDock");
      var scrollTarget = (targetCard && !targetCard.hidden) ? targetCard : $("studioDock");
      if (!scrollTarget || scrollTarget.hidden) return null;

      var reduce = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;
      var doScroll = function () {
        try {
          scrollTarget.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
        } catch (e) {
          try { scrollTarget.scrollIntoView(); } catch (e2) {}
        }
      };
      if (typeof root.requestAnimationFrame === "function") {
        root.requestAnimationFrame(function () {
          root.requestAnimationFrame(doScroll);
        });
      } else {
        doScroll();
      }
      return scrollTarget;
    }

    /* ---------- 4. Inline Inspector Thread Segmented Control (1 / 2 / 3) ---------- */
    var threadSelect = $("threads");
    var threadSegBtns = doc.querySelectorAll("#inspectorThreads [data-thread-val]");
    function syncThreadSeg() {
      if (!threadSelect) return;
      var cur = String(threadSelect.value || "1");
      Array.prototype.forEach.call(threadSegBtns, function (b) {
        var val = b.getAttribute("data-thread-val");
        var exists = Array.prototype.some.call(threadSelect.options, function (o) { return o.value === val; });
        b.disabled = !exists || threadSelect.disabled;
        b.setAttribute("aria-pressed", String(cur === val));
      });
    }
    Array.prototype.forEach.call(threadSegBtns, function (b) {
      b.addEventListener("click", function () {
        if (!threadSelect || b.disabled) return;
        threadSelect.value = b.getAttribute("data-thread-val");
        threadSelect.dispatchEvent(new Event("change", { bubbles: true }));
        syncThreadSeg();
      });
    });
    if (threadSelect) {
      threadSelect.addEventListener("change", syncThreadSeg);
      if (typeof MutationObserver === "function") {
        new MutationObserver(syncThreadSeg).observe(threadSelect, { childList: true, attributes: true, attributeFilter: ["disabled"] });
      }
      setTimeout(syncThreadSeg, 150);
    }

    /* ---------- 5. Real Audio Waveform Deck (#vpWaveformCanvas) ---------- */
    var waveCanvas = $("vpWaveformCanvas");
    var waveEmpty = $("vpWaveformEmpty");
    var waveTime = $("vpWaveformTime");
    var waveTitle = $("vpWaveformTitle");
    var wavePlayBtn = $("vpWavePlayBtn");
    var preTrimStartEl = $("preTrimStart");
    var preTrimEndEl = $("preTrimEnd");
    var preTrimResetEl = $("preTrimReset");
    var preTrimSetStartEl = $("preTrimSetStart");
    var preTrimSetEndEl = $("preTrimSetEnd");
    var playerEl = $("player");
    var wavePeaks = null;
    var waveDurationSec = 0;
    var waveDecodeToken = 0;
    var lastWaveFile = null;
    var lastWaveUsedPcm = false;
    var wavePreviewAudio = typeof Audio === "function" ? new Audio() : null;
    var wavePreviewUrl = "";
    var wavePlayheadSec = 0;
    var waveRafId = 0;
    if (wavePreviewAudio) wavePreviewAudio.preload = "metadata";

    function stopWavePreview(resetPos) {
      if (waveRafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(waveRafId);
        waveRafId = 0;
      }
      if (wavePreviewAudio) {
        try { wavePreviewAudio.pause(); } catch (e) {}
        if (resetPos) {
          try { wavePreviewAudio.currentTime = 0; } catch (e2) {}
          wavePlayheadSec = 0;
        }
      }
      syncWavePlayBtn();
    }

    function syncWavePlayBtn() {
      if (!wavePlayBtn) return;
      var hasAudio = !!(wavePreviewUrl || (playerEl && playerEl.src));
      wavePlayBtn.disabled = !hasAudio;
      var isPlaying = !!(wavePreviewAudio && !wavePreviewAudio.paused && !wavePreviewAudio.ended);
      wavePlayBtn.textContent = isPlaying ? "⏸ Jeda" : "▶ Putar";
      wavePlayBtn.classList.toggle("is-playing", isPlaying);
    }

    function parseTrimInputSec(raw) {
      var s = String(raw == null ? "" : raw).trim().replace(/,/g, ".");
      if (!s) return 0;
      if (s.indexOf(":") >= 0) {
        var parts = s.split(":");
        if (parts.length === 2) return Math.max(0, (parseFloat(parts[0]) || 0) * 60 + (parseFloat(parts[1]) || 0));
        if (parts.length === 3) return Math.max(0, (parseFloat(parts[0]) || 0) * 3600 + (parseFloat(parts[1]) || 0) * 60 + (parseFloat(parts[2]) || 0));
      }
      var n = parseFloat(s);
      return (Number.isFinite(n) && n > 0) ? n : 0;
    }

    function fmtTrimInputSec(sec) {
      var v = Math.max(0, Math.round((Number(sec) || 0) * 10) / 10);
      var h = Math.floor(v / 3600);
      var rem = v - h * 3600;
      var m = Math.floor(rem / 60);
      var s = Math.round((rem - m * 60) * 10) / 10;
      if (s >= 60) { s = 0; m++; }
      if (m >= 60) { m = 0; h++; }
      var sInt = Math.floor(s);
      var sFrac = Math.round((s - sInt) * 10);
      var sStr = (sInt < 10 ? "0" : "") + sInt + (sFrac > 0 ? "." + sFrac : "");
      if (h > 0) return h + ":" + (m < 10 ? "0" : "") + m + ":" + sStr;
      return m + ":" + sStr;
    }

    function getTrimRangeSec(dur) {
      var d = Number(dur) || waveDurationSec || 0;
      if (!(d > 0)) return { start: 0, end: 0, active: false };
      var sRaw = preTrimStartEl && preTrimStartEl.value !== "" ? parseTrimInputSec(preTrimStartEl.value) : 0;
      var eRaw = preTrimEndEl && preTrimEndEl.value !== "" ? parseTrimInputSec(preTrimEndEl.value) : 0;
      var start = Math.min(d, sRaw);
      var end = eRaw > start ? Math.min(d, eRaw) : d;
      if (end <= start) { start = 0; end = d; }
      return { start: start, end: end, active: start > 0 || end < d - 0.05 };
    }

    function getTimelineInfo() {
      if (wavePreviewAudio && wavePreviewUrl) {
        var pd = (Number.isFinite(wavePreviewAudio.duration) && wavePreviewAudio.duration > 0)
          ? wavePreviewAudio.duration
          : waveDurationSec;
        var pc = Number.isFinite(wavePreviewAudio.currentTime) ? wavePreviewAudio.currentTime : wavePlayheadSec;
        if (!wavePreviewAudio.paused || !playerEl || playerEl.paused) {
          return { currentAbs: pc || wavePlayheadSec || 0, totalSec: pd || 0, abMode: "original", hasMultiChunk: false };
        }
      }
      var host = root.VPStudioHost;
      if (host && typeof host.getTimelineState === "function") {
        var st = host.getTimelineState();
        if (st && st.totalSec > 0) return st;
      }
      var dur = (playerEl && Number.isFinite(playerEl.duration) && playerEl.duration > 0)
        ? playerEl.duration
        : waveDurationSec;
      var cur = (playerEl && Number.isFinite(playerEl.currentTime)) ? playerEl.currentTime : wavePlayheadSec;
      return { currentAbs: cur, totalSec: dur || 0, abMode: "vocal", hasMultiChunk: false };
    }

    function drawWaveform(progressRatio) {
      if (!waveCanvas) return;
      var rect = waveCanvas.getBoundingClientRect();
      var dpr = Math.min(2, root.devicePixelRatio || 1);
      var w = Math.max(200, Math.round(rect.width || 600));
      var h = Math.max(64, Math.round(rect.height || 92));
      if (waveCanvas.width !== w * dpr || waveCanvas.height !== h * dpr) {
        waveCanvas.width = w * dpr;
        waveCanvas.height = h * dpr;
      }
      var ctx = waveCanvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      var cs = root.getComputedStyle(doc.documentElement);
      var monitorBg = (cs.getPropertyValue("--monitor-bg") || "").trim();
      var accent = monitorBg ? "#38a3ff" : (cs.getPropertyValue("--accent") || "#0e74ff").trim();
      var accentBright = monitorBg ? "#7fd0ff" : accent;
      var mutedLine = monitorBg ? "rgba(148, 163, 184, 0.44)" : (cs.getPropertyValue("--line-strong") || "#cdbfa9").trim();
      var dimmedLine = monitorBg ? "rgba(148, 163, 184, 0.22)" : "rgba(148, 163, 184, 0.30)";
      var midY = h / 2;

      if (!wavePeaks || !wavePeaks.length) {
        ctx.strokeStyle = mutedLine;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(12, midY);
        ctx.lineTo(w - 12, midY);
        ctx.stroke();
        ctx.restore();
        return;
      }

      var info = getTimelineInfo();
      var dur = info.totalSec || waveDurationSec || 0;
      var trim = getTrimRangeSec(dur);
      var innerW = w - 16;
      var startX = trim.active && dur > 0 ? 8 + (trim.start / dur) * innerW : 8;
      var endX = trim.active && dur > 0 ? 8 + (trim.end / dur) * innerW : 8 + innerW;

      if (trim.active && endX > startX) {
        ctx.fillStyle = "rgba(56, 163, 255, 0.14)";
        ctx.fillRect(startX, 3, endX - startX, h - 6);
      }

      var count = wavePeaks.length;
      var gap = 2;
      var barW = Math.max(2, (innerW - gap * (count - 1)) / count);
      var ratio = Math.max(0, Math.min(1, Number(progressRatio) || 0));
      var playX = 8 + ratio * innerW;

      for (var i = 0; i < count; i++) {
        var x = 8 + i * (barW + gap);
        var cx = x + barW * 0.5;
        var amp = Math.max(0.06, Math.min(1, wavePeaks[i]));
        var bh = amp * (h - 18);
        if (trim.active) {
          var inRange = cx >= startX && cx <= endX;
          if (inRange) ctx.fillStyle = x <= playX ? accentBright : accent;
          else ctx.fillStyle = dimmedLine;
        } else {
          ctx.fillStyle = x <= playX ? accent : mutedLine;
        }
        ctx.fillRect(x, midY - bh / 2, barW, bh);
      }

      if (trim.active && endX > startX) {
        ctx.fillStyle = "#5ec0ff";
        ctx.fillRect(startX - 1, 3, 2, h - 6);
        ctx.fillRect(endX - 1, 3, 2, h - 6);
        ctx.fillRect(startX - 3, 3, 6, 4);
        ctx.fillRect(endX - 3, 3, 6, 4);
      }

      if (ratio > 0 && ratio < 1) {
        ctx.fillStyle = trim.active ? "#ffffff" : accent;
        ctx.fillRect(playX - 1, 4, 2, h - 8);
      }
      ctx.restore();
    }

    function clearWaveform() {
      waveDecodeToken += 1;
      wavePeaks = null;
      waveDurationSec = 0;
      wavePlayheadSec = 0;
      lastWaveFile = null;
      lastWaveUsedPcm = false;
      stopWavePreview(true);
      if (wavePreviewUrl) {
        try { URL.revokeObjectURL(wavePreviewUrl); } catch (e) {}
        wavePreviewUrl = "";
      }
      if (wavePreviewAudio) {
        try { wavePreviewAudio.removeAttribute("src"); wavePreviewAudio.load(); } catch (e2) {}
      }
      if (waveTitle) waveTitle.textContent = "Siap memantau audio";
      if (waveTime) waveTime.textContent = "00:00 / 00:00";
      if (waveEmpty) {
        waveEmpty.hidden = false;
        waveEmpty.textContent = "Pilih berkas audio/video untuk melihat bentuk gelombang dan klik untuk melompat posisi waktu.";
      }
      syncWavePlayBtn();
      drawWaveform(0);
    }

    function loadWavePreviewBlob(fileOrBlob) {
      if (!wavePreviewAudio || !fileOrBlob) return;
      if (lastWaveFile === fileOrBlob && wavePreviewUrl) return;
      stopWavePreview(true);
      if (wavePreviewUrl) {
        try { URL.revokeObjectURL(wavePreviewUrl); } catch (e) {}
        wavePreviewUrl = "";
      }
      try {
        wavePreviewUrl = URL.createObjectURL(fileOrBlob);
        wavePreviewAudio.src = wavePreviewUrl;
      } catch (e2) {
        wavePreviewUrl = "";
      }
      syncWavePlayBtn();
    }

    async function setWaveformSource(fileOrBlob, opts) {
      opts = opts || {};
      if (!waveCanvas) return;
      if (!fileOrBlob && !opts.pcmLeft) { clearWaveform(); return; }

      if (fileOrBlob) loadWavePreviewBlob(fileOrBlob);

      var label = opts.name || (fileOrBlob && fileOrBlob.name) || "Audio aktif";
      if (waveTitle) waveTitle.textContent = label;
      if (Number.isFinite(opts.durationSec) && opts.durationSec > 0) {
        waveDurationSec = opts.durationSec;
        if (waveTime) waveTime.textContent = "00:00 / " + fmtSec(waveDurationSec);
      }

      /* Fast path: reuse PCM already decoded by openFile() — zero duplicate decode & zero extra RAM. */
      if (opts.pcmLeft && opts.pcmLeft.length) {
        if (lastWaveFile === fileOrBlob && lastWaveUsedPcm && wavePeaks) { syncWavePlayBtn(); drawWaveform(0); return; }
        var pcmToken = ++waveDecodeToken;
        lastWaveFile = fileOrBlob || null;
        lastWaveUsedPcm = true;
        if (opts.pcmLeft.length > 2000000) {
          if (waveEmpty) {
            waveEmpty.hidden = false;
            waveEmpty.textContent = "Menganalisis bentuk gelombang audio…";
          }
          var asyncPeaks = await extractPeaksChunked(opts.pcmLeft, 96, function () { return pcmToken !== waveDecodeToken; }, wavePeaks);
          if (pcmToken !== waveDecodeToken || !asyncPeaks) return;
          wavePeaks = asyncPeaks;
        } else {
          wavePeaks = extractPeaksFromFloat32(opts.pcmLeft, 96, wavePeaks);
        }
        if (waveEmpty) waveEmpty.hidden = true;
        syncWavePlayBtn();
        drawWaveform(0);
        return;
      }

      /* Deduplicate: skip redundant decodeAudioData if same File object is already decoded/decoding. */
      if (fileOrBlob && lastWaveFile === fileOrBlob) return;
      lastWaveFile = fileOrBlob;
      lastWaveUsedPcm = false;

      /* Prevent iOS Safari Jetsam OOM: decodeAudioData loads the entire file + full PCM into main-thread RAM.
         Normal songs/Reels (<40 MB mobile, <100 MB desktop) render waveform; huge movies skip waveform safely. */
      var maxDecodeBytes = isMobileDevice() ? (40 * 1024 * 1024) : (100 * 1024 * 1024);
      if (fileOrBlob && fileOrBlob.size > maxDecodeBytes) {
        waveDecodeToken += 1;
        wavePeaks = null;
        if (waveEmpty) {
          waveEmpty.hidden = false;
          waveEmpty.textContent = "Berkas besar (" + fmtBytes(fileOrBlob.size) + ") — pratinjau waveform dilewati untuk menjaga RAM perangkat. Pemrosesan & seek tetap aktif.";
        }
        syncWavePlayBtn();
        drawWaveform(0);
        return;
      }

      var token = ++waveDecodeToken;
      if (waveEmpty) {
        waveEmpty.hidden = false;
        waveEmpty.textContent = "Menganalisis bentuk gelombang audio…";
      }
      var AudioCtx = root.AudioContext || root.webkitAudioContext;
      if (!AudioCtx) {
        if (waveEmpty) waveEmpty.textContent = "Browser tidak mendukung Web Audio API untuk pratinjau waveform.";
        return;
      }
      var ctx = null;
      try {
        var buf = await fileOrBlob.arrayBuffer();
        if (token !== waveDecodeToken) return;
        ctx = new AudioCtx();
        var decoded = await ctx.decodeAudioData(buf);
        if (token !== waveDecodeToken) return;
        waveDurationSec = decoded.duration || waveDurationSec;
        var ch0 = decoded.getChannelData(0);
        wavePeaks = ch0.length > 2000000
          ? await extractPeaksChunked(ch0, 96, function () { return token !== waveDecodeToken; }, wavePeaks)
          : extractPeaksFromFloat32(ch0, 96, wavePeaks);
        if (token !== waveDecodeToken || !wavePeaks) return;
        if (waveEmpty) waveEmpty.hidden = true;
        if (waveTime && waveDurationSec > 0) waveTime.textContent = "00:00 / " + fmtSec(waveDurationSec);
        syncWavePlayBtn();
        drawWaveform(0);
      } catch (e) {
        if (token === waveDecodeToken) {
          wavePeaks = null;
          if (waveEmpty) {
            waveEmpty.hidden = false;
            waveEmpty.textContent = "Codec audio tidak dapat didekode untuk waveform di browser ini. Pemutaran & pemrosesan tetap berjalan normal.";
          }
          syncWavePlayBtn();
          drawWaveform(0);
        }
      } finally {
        if (ctx && ctx.state !== "closed") { try { ctx.close(); } catch (e2) {} }
      }
    }

    function syncPlayerWave() {
      var info = getTimelineInfo();
      var dur = info.totalSec || waveDurationSec || 0;
      var cur = Math.max(0, info.currentAbs || 0);
      wavePlayheadSec = cur;
      if (waveTime && dur > 0) waveTime.textContent = fmtSec(cur) + " / " + fmtSec(dur);
      drawWaveform(dur > 0 ? cur / dur : 0);
    }

    function tickWavePreview() {
      if (!wavePreviewAudio || wavePreviewAudio.paused || wavePreviewAudio.ended) {
        waveRafId = 0;
        syncWavePlayBtn();
        return;
      }
      var dur = (Number.isFinite(wavePreviewAudio.duration) && wavePreviewAudio.duration > 0)
        ? wavePreviewAudio.duration
        : waveDurationSec;
      var trim = getTrimRangeSec(dur);
      if (trim.active && wavePreviewAudio.currentTime >= trim.end) {
        wavePreviewAudio.pause();
        wavePreviewAudio.currentTime = trim.end;
        wavePlayheadSec = trim.end;
        syncPlayerWave();
        syncWavePlayBtn();
        waveRafId = 0;
        return;
      }
      syncPlayerWave();
      if (typeof requestAnimationFrame === "function") waveRafId = requestAnimationFrame(tickWavePreview);
    }

    if (wavePreviewAudio) {
      wavePreviewAudio.addEventListener("loadedmetadata", function () {
        if (Number.isFinite(wavePreviewAudio.duration) && wavePreviewAudio.duration > 0) {
          waveDurationSec = wavePreviewAudio.duration;
        }
        syncWavePlayBtn();
        syncPlayerWave();
      });
      wavePreviewAudio.addEventListener("timeupdate", function () {
        var dur = (Number.isFinite(wavePreviewAudio.duration) && wavePreviewAudio.duration > 0)
          ? wavePreviewAudio.duration
          : waveDurationSec;
        var trim = getTrimRangeSec(dur);
        if (trim.active && !wavePreviewAudio.paused && wavePreviewAudio.currentTime >= trim.end) {
          wavePreviewAudio.pause();
          wavePreviewAudio.currentTime = trim.end;
        }
        syncPlayerWave();
      });
      wavePreviewAudio.addEventListener("play", function () {
        if (playerEl && !playerEl.paused) { try { playerEl.pause(); } catch (e) {} }
        syncWavePlayBtn();
        if (typeof requestAnimationFrame === "function" && !waveRafId) waveRafId = requestAnimationFrame(tickWavePreview);
      });
      wavePreviewAudio.addEventListener("pause", function () {
        stopWavePreview(false);
        syncPlayerWave();
      });
      wavePreviewAudio.addEventListener("ended", function () {
        stopWavePreview(false);
        syncPlayerWave();
      });
    }

    if (wavePlayBtn) {
      wavePlayBtn.addEventListener("click", function () {
        if (!wavePreviewAudio || !wavePreviewUrl) return;
        if (!wavePreviewAudio.paused && !wavePreviewAudio.ended) {
          wavePreviewAudio.pause();
          return;
        }
        var dur = (Number.isFinite(wavePreviewAudio.duration) && wavePreviewAudio.duration > 0)
          ? wavePreviewAudio.duration
          : waveDurationSec;
        var trim = getTrimRangeSec(dur);
        if (trim.active) {
          if (wavePreviewAudio.currentTime < trim.start || wavePreviewAudio.currentTime >= trim.end - 0.05) {
            try { wavePreviewAudio.currentTime = trim.start; } catch (e) {}
          }
        } else if (wavePreviewAudio.ended) {
          try { wavePreviewAudio.currentTime = 0; } catch (e2) {}
        }
        var pr = wavePreviewAudio.play();
        if (pr && typeof pr.catch === "function") pr.catch(function () {});
      });
    }

    if (playerEl) {
      playerEl.addEventListener("timeupdate", syncPlayerWave);
      playerEl.addEventListener("loadedmetadata", syncPlayerWave);
      playerEl.addEventListener("seeked", syncPlayerWave);
      playerEl.addEventListener("play", function () { stopWavePreview(false); syncPlayerWave(); });
      playerEl.addEventListener("pause", syncPlayerWave);
    }

    function onTrimChanged() {
      var info = getTimelineInfo();
      var dur = info.totalSec || waveDurationSec || 0;
      var cur = Math.max(0, info.currentAbs || wavePlayheadSec || 0);
      drawWaveform(dur > 0 ? cur / dur : 0);
    }
    if (preTrimStartEl) preTrimStartEl.addEventListener("input", onTrimChanged);
    if (preTrimEndEl) preTrimEndEl.addEventListener("input", onTrimChanged);
    if (preTrimResetEl) preTrimResetEl.addEventListener("click", function () { setTimeout(onTrimChanged, 0); });

    if (preTrimSetStartEl) {
      preTrimSetStartEl.addEventListener("click", function () {
        var info = getTimelineInfo();
        var cur = Math.max(0, info.currentAbs || wavePlayheadSec || 0);
        if (preTrimStartEl) {
          preTrimStartEl.value = fmtTrimInputSec(cur);
          preTrimStartEl.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
    }
    if (preTrimSetEndEl) {
      preTrimSetEndEl.addEventListener("click", function () {
        var info = getTimelineInfo();
        var cur = Math.max(0, info.currentAbs || wavePlayheadSec || 0);
        if (preTrimEndEl && cur > 0) {
          preTrimEndEl.value = fmtTrimInputSec(cur);
          preTrimEndEl.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
    }

    if (waveCanvas) {
      var dragMode = "";
      var dragPointerId = null;

      function clientXToRatio(clientX) {
        var rect = waveCanvas.getBoundingClientRect();
        if (!(rect.width > 0)) return 0;
        var innerW = Math.max(1, rect.width - 16);
        return Math.max(0, Math.min(1, (clientX - rect.left - 8) / innerW));
      }

      function applySeekAtRatio(ratio, dur) {
        var targetAbs = ratio * dur;
        wavePlayheadSec = targetAbs;
        if (wavePreviewAudio && wavePreviewUrl) {
          try { wavePreviewAudio.currentTime = Math.min(dur, targetAbs); } catch (e) {}
        }
        var host = root.VPStudioHost;
        if (host && typeof host.seekToAbsolute === "function") {
          host.seekToAbsolute(targetAbs);
        } else if (playerEl && Number.isFinite(playerEl.duration) && playerEl.duration > 0) {
          playerEl.currentTime = Math.min(playerEl.duration, targetAbs);
        }
        if (waveTime) waveTime.textContent = fmtSec(targetAbs) + " / " + fmtSec(dur);
        drawWaveform(ratio);
      }

      function applyDragAtClientX(clientX) {
        var info = getTimelineInfo();
        var dur = info.totalSec || waveDurationSec || 0;
        if (!(dur > 0)) return;
        var ratio = clientXToRatio(clientX);
        var sec = Math.round(ratio * dur * 10) / 10;

        if (dragMode === "start" && preTrimStartEl) {
          var trimS = getTrimRangeSec(dur);
          var maxStart = Math.max(0, trimS.end - 0.5);
          var nextStart = Math.max(0, Math.min(maxStart, sec));
          preTrimStartEl.value = fmtTrimInputSec(nextStart);
          preTrimStartEl.dispatchEvent(new Event("input", { bubbles: true }));
          applySeekAtRatio(nextStart / dur, dur);
          return;
        }
        if (dragMode === "end" && preTrimEndEl) {
          var trimE = getTrimRangeSec(dur);
          var minEnd = Math.min(dur, trimE.start + 0.5);
          var nextEnd = Math.max(minEnd, Math.min(dur, sec));
          preTrimEndEl.value = fmtTrimInputSec(nextEnd);
          preTrimEndEl.dispatchEvent(new Event("input", { bubbles: true }));
          applySeekAtRatio(nextEnd / dur, dur);
          return;
        }
        applySeekAtRatio(ratio, dur);
      }

      function startDrag(clientX, pointerId) {
        var info = getTimelineInfo();
        var dur = info.totalSec || waveDurationSec || 0;
        if (!(dur > 0)) return;
        var rect = waveCanvas.getBoundingClientRect();
        var relX = clientX - rect.left;
        var innerW = Math.max(1, rect.width - 16);
        var trim = getTrimRangeSec(dur);
        dragMode = "seek";
        if (trim.active) {
          var startX = 8 + (trim.start / dur) * innerW;
          var endX = 8 + (trim.end / dur) * innerW;
          var dStart = Math.abs(relX - startX);
          var dEnd = Math.abs(relX - endX);
          var hitTol = 24;
          if (dStart <= hitTol && dStart <= dEnd) dragMode = "start";
          else if (dEnd <= hitTol) dragMode = "end";
        }
        dragPointerId = pointerId != null ? pointerId : null;
        if (dragPointerId != null && typeof waveCanvas.setPointerCapture === "function") {
          try { waveCanvas.setPointerCapture(dragPointerId); } catch (e) {}
        }
        applyDragAtClientX(clientX);
      }

      function endDrag() {
        if (dragPointerId != null && typeof waveCanvas.releasePointerCapture === "function") {
          try { waveCanvas.releasePointerCapture(dragPointerId); } catch (e) {}
        }
        dragMode = "";
        dragPointerId = null;
      }

      if (typeof root.PointerEvent === "function") {
        waveCanvas.addEventListener("pointerdown", function (ev) {
          if (ev.button != null && ev.button !== 0) return;
          ev.preventDefault();
          startDrag(ev.clientX, ev.pointerId);
        });
        waveCanvas.addEventListener("pointermove", function (ev) {
          if (!dragMode) return;
          if (dragPointerId != null && ev.pointerId !== dragPointerId) return;
          ev.preventDefault();
          applyDragAtClientX(ev.clientX);
        });
        waveCanvas.addEventListener("pointerup", endDrag);
        waveCanvas.addEventListener("pointercancel", endDrag);
      } else {
        waveCanvas.addEventListener("touchstart", function (ev) {
          if (!ev.touches || !ev.touches.length) return;
          ev.preventDefault();
          startDrag(ev.touches[0].clientX, null);
        }, { passive: false });
        waveCanvas.addEventListener("touchmove", function (ev) {
          if (!dragMode || !ev.touches || !ev.touches.length) return;
          ev.preventDefault();
          applyDragAtClientX(ev.touches[0].clientX);
        }, { passive: false });
        waveCanvas.addEventListener("touchend", endDrag);
        waveCanvas.addEventListener("touchcancel", endDrag);
        waveCanvas.addEventListener("mousedown", function (ev) { startDrag(ev.clientX, null); });
        root.addEventListener("mousemove", function (ev) { if (dragMode) applyDragAtClientX(ev.clientX); });
        root.addEventListener("mouseup", endDrag);
      }

      root.addEventListener("resize", syncPlayerWave);
      syncWavePlayBtn();
      drawWaveform(0);
    }

    /* ---------- 6. Media Library / File Manager Workspace (#libraryView) ---------- */
    var libFilter = "all";
    var libViewMode = "grid";
    var libItemsEl = $("libItems");
    var libCountEl = $("libCountBadge");
    var libStorageText = $("libStorageText");
    var libStorageBar = $("libStorageBar");
    var libCleanMsg = $("libCleanMsg");

    function readHistoryItems() {
      try {
        var raw = root.localStorage && root.localStorage.getItem("musicremover-v1-history");
        var arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
      } catch (e) { return []; }
    }

    function deleteHistoryItemAt(idx) {
      try {
        var rows = readHistoryItems();
        if (idx < 0 || idx >= rows.length) return;
        rows.splice(idx, 1);
        if (rows.length) root.localStorage.setItem("musicremover-v1-history", JSON.stringify(rows));
        else root.localStorage.removeItem("musicremover-v1-history");
      } catch (e) {}
      if (libCleanMsg) libCleanMsg.textContent = "1 riwayat dihapus.";
      renderLibrary();
    }

    function clearAllHistoryItems() {
      var origYes = $("historyClearYes");
      if (origYes) {
        origYes.click();
      } else {
        try { root.localStorage.removeItem("musicremover-v1-history"); } catch (e) {}
      }
      if (libCleanMsg) libCleanMsg.textContent = "Semua riwayat proses berhasil dihapus.";
      renderLibrary();
    }

    function collectLibraryEntries() {
      var entries = [];
      var resultRows = doc.querySelectorAll("#list > li.result-list-item");
      Array.prototype.forEach.call(resultRows, function (li, idx) {
        var title = (li.querySelector(".result-item-title") || {}).textContent || ("Hasil Vokal #" + (idx + 1));
        var meta = (li.querySelector(".result-item-meta") || {}).textContent || "";
        var dlBtn = li.querySelector('.track-actions button[data-action="download"]') || li.querySelector(".track-actions button");
        entries.push({
          category: "session",
          badge: "Hasil Vokal",
          title: title.trim(),
          meta: meta.trim(),
          onPlay: function () {
            openResultsPanel({ scroll: true, panel: "result" });
            if (root.VPStudioHost && typeof root.VPStudioHost.playPiece === "function") {
              root.VPStudioHost.playPiece(idx);
            } else if ($("abVocal")) {
              $("abVocal").click();
            }
          },
          onDownload: dlBtn
            ? function () { dlBtn.click(); }
            : function () { openResultsPanel({ scroll: true, panel: "export" }); }
        });
      });

      var batchRows = doc.querySelectorAll("#batchList .batch-item");
      Array.prototype.forEach.call(batchRows, function (row, idx) {
        var spans = row.querySelectorAll("span");
        var name = spans[0] ? spans[0].textContent.trim() : ("Antrean #" + (idx + 1));
        var size = spans[1] ? spans[1].textContent.trim() : "";
        entries.push({
          category: "batch",
          badge: "Batch",
          title: name,
          meta: size ? ("Ukuran: " + size) : "Dalam antrean batch",
          onOpen: function () {
            switchWorkspace("vocal", true);
            setMobilePane("stage");
            var tab = $("srcTabBatch");
            if (tab) tab.click();
          }
        });
      });

      readHistoryItems().forEach(function (h, hIdx) {
        var s = (h && h.settings && typeof h.settings === "object") ? h.settings : null;
        var metaParts = [];
        var modelTxt = (s && (s.modelLabel || s.model)) || h.model;
        if (modelTxt) metaParts.push(modelTxt);
        if (s && s.backend) metaParts.push(s.backend);
        var bytesNum = Number(h.bytes);
        if (Number.isFinite(bytesNum) && bytesNum > 0) metaParts.push(fmtBytes(bytesNum));
        if (h.audioSec) metaParts.push("Durasi " + fmtSec(h.audioSec));
        var elapsedNum = Number.isFinite(Number(h.elapsedMs)) ? Number(h.elapsedMs) : (Number.isFinite(Number(h.wallMs)) ? Number(h.wallMs) : NaN);
        if (Number.isFinite(elapsedNum) && elapsedNum >= 0) metaParts.push("Proses " + (elapsedNum / 1000).toFixed(1) + " dtk");
        var threadsTxt = (s && s.threads) || h.req;
        if (threadsTxt) metaParts.push(threadsTxt + " thread");
        var stamp = h.when || h.ts;
        if (stamp) {
          try { metaParts.push(new Date(stamp).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })); } catch (e) {}
        }
        entries.push({
          category: "history",
          badge: h.kind ? ("Riwayat · " + h.kind) : (h.ok === "ok" ? "Riwayat · Selesai" : "Riwayat"),
          title: h.name || "Berkas audio",
          meta: metaParts.join(" · "),
          onDelete: function () { deleteHistoryItemAt(hIdx); }
        });
      });

      return entries;
    }

    async function refreshLibStorage() {
      if (!libStorageText) return;
      var nav = root.navigator;
      if (!nav || !nav.storage || typeof nav.storage.estimate !== "function") {
        libStorageText.textContent = "Browser tidak melaporkan kuota penyimpanan lokal.";
        return;
      }
      try {
        var est = await nav.storage.estimate();
        var used = Number(est && est.usage) || 0;
        var quota = Number(est && est.quota) || 0;
        var pct = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;
        var persisted = null;
        try { if (typeof nav.storage.persisted === "function") persisted = await nav.storage.persisted(); } catch (e) {}
        libStorageText.textContent = "Terpakai " + fmtBytes(used) + (quota > 0 ? " dari " + fmtBytes(quota) + " (" + pct + "%)" : "")
          + (persisted === true ? " · Penyimpanan persisten aktif." : " · Mode sementara (aktifkan persisten agar browser tidak membersihkan cache otomatis).");
        if (libStorageBar) libStorageBar.style.width = pct + "%";
      } catch (e) {
        libStorageText.textContent = "Gagal memeriksa kuota penyimpanan perangkat.";
      }
    }

    var libClearHistBtn = $("libClearHistBtn");
    var libClearHistTimer = 0;
    function resetLibClearConfirm() {
      if (libClearHistTimer) { clearTimeout(libClearHistTimer); libClearHistTimer = 0; }
      if (libClearHistBtn) {
        libClearHistBtn.removeAttribute("data-confirm");
        libClearHistBtn.textContent = "Hapus Semua";
      }
    }
    if (libClearHistBtn) {
      libClearHistBtn.addEventListener("click", function () {
        if (libClearHistBtn.getAttribute("data-confirm") === "1") {
          resetLibClearConfirm();
          clearAllHistoryItems();
          return;
        }
        libClearHistBtn.setAttribute("data-confirm", "1");
        libClearHistBtn.textContent = "Yakin hapus?";
        if (libClearHistTimer) clearTimeout(libClearHistTimer);
        libClearHistTimer = setTimeout(resetLibClearConfirm, 4000);
      });
    }

    function renderLibrary() {
      if (!libItemsEl) return;
      refreshLibStorage();
      var all = collectLibraryEntries();
      var filtered = libFilter === "all" ? all : all.filter(function (x) { return x.category === libFilter; });
      if (libCountEl) libCountEl.textContent = filtered.length + " item";
      libItemsEl.setAttribute("data-view", libViewMode);
      if (libClearHistBtn) {
        var hasHistory = filtered.some(function (x) { return x.category === "history"; });
        libClearHistBtn.hidden = !hasHistory;
        if (!hasHistory) resetLibClearConfirm();
      }

      if (!filtered.length) {
        var emptyDiv = doc.createElement("div");
        emptyDiv.className = "lib-empty";
        emptyDiv.textContent = "Belum ada media pada kategori ini. Pilih berkas di Vocal Studio atau jalankan pemrosesan untuk mengisi Media Library.";
        libItemsEl.replaceChildren(emptyDiv);
        return;
      }
      libItemsEl.replaceChildren();
      filtered.forEach(function (item) {
        var card = doc.createElement("article");
        card.className = "lib-card";
        var top = doc.createElement("div");
        top.className = "lib-card-top";
        var badge = doc.createElement("span");
        badge.className = "badge";
        badge.textContent = item.badge;
        top.appendChild(badge);
        if (item.onDelete) {
          var delBtn = doc.createElement("button");
          delBtn.type = "button";
          delBtn.className = "lib-card-del";
          delBtn.textContent = "×";
          delBtn.title = "Hapus riwayat ini";
          delBtn.setAttribute("aria-label", "Hapus riwayat " + item.title);
          delBtn.addEventListener("click", item.onDelete);
          top.appendChild(delBtn);
        }
        card.appendChild(top);

        var title = doc.createElement("div");
        title.className = "lib-card-title";
        title.textContent = item.title;
        card.appendChild(title);

        if (item.meta) {
          var meta = doc.createElement("div");
          meta.className = "lib-card-meta";
          meta.textContent = item.meta;
          card.appendChild(meta);
        }

        if (item.onPlay || item.onDownload || item.onOpen) {
          var act = doc.createElement("div");
          act.className = "lib-card-actions";
          if (item.onPlay) {
            var pb = doc.createElement("button");
            pb.type = "button"; pb.textContent = "Putar";
            pb.addEventListener("click", item.onPlay);
            act.appendChild(pb);
          }
          if (item.onDownload) {
            var db = doc.createElement("button");
            db.type = "button"; db.className = "ghost"; db.textContent = "Unduh";
            db.addEventListener("click", item.onDownload);
            act.appendChild(db);
          }
          if (item.onOpen) {
            var ob = doc.createElement("button");
            ob.type = "button"; ob.className = "ghost"; ob.textContent = "Buka Antrean";
            ob.addEventListener("click", item.onOpen);
            act.appendChild(ob);
          }
          card.appendChild(act);
        }
        libItemsEl.appendChild(card);
      });
    }

    Array.prototype.forEach.call(doc.querySelectorAll("[data-lib-filter]"), function (b) {
      b.addEventListener("click", function () {
        libFilter = b.getAttribute("data-lib-filter") || "all";
        Array.prototype.forEach.call(doc.querySelectorAll("[data-lib-filter]"), function (x) {
          x.setAttribute("aria-pressed", String(x === b));
        });
        renderLibrary();
      });
    });

    Array.prototype.forEach.call(doc.querySelectorAll("[data-lib-view]"), function (b) {
      b.addEventListener("click", function () {
        libViewMode = b.getAttribute("data-lib-view") || "grid";
        Array.prototype.forEach.call(doc.querySelectorAll("[data-lib-view]"), function (x) {
          x.setAttribute("aria-pressed", String(x === b));
        });
        renderLibrary();
      });
    });

    var libPersistBtn = $("libPersistBtn");
    if (libPersistBtn) {
      libPersistBtn.addEventListener("click", function () {
        var orig = $("storagePersist");
        if (orig) orig.click();
        setTimeout(refreshLibStorage, 400);
      });
    }
    var libExportHistBtn = $("libExportHistBtn");
    if (libExportHistBtn) {
      libExportHistBtn.addEventListener("click", function () {
        var orig = $("historyExport");
        if (orig) orig.click();
      });
    }
    var libCleanTempBtn = $("libCleanTempBtn");
    if (libCleanTempBtn) {
      libCleanTempBtn.addEventListener("click", function () {
        var dropBtn = $("drop");
        if (dropBtn && !dropBtn.disabled) dropBtn.click();
        if (libCleanMsg) {
          libCleanMsg.textContent = "Sesi model & buffer sementara dibersihkan. Riwayat dan hasil unduhan tetap dipertahankan.";
        }
        refreshLibStorage();
      });
    }
    var libClearModelBtn = $("libClearModelBtn");
    if (libClearModelBtn) {
      libClearModelBtn.addEventListener("click", function () {
        var setBtn = $("navSettings");
        if (setBtn) setBtn.click();
        var clearBtn = $("storageClear");
        if (clearBtn) setTimeout(function () { clearBtn.scrollIntoView({ behavior: "smooth", block: "center" }); }, 120);
      });
    }

    /* ---------- 7. Sync Engine Status in Sidebar ---------- */
    function syncEngineSidebar(gpuState) {
      var el = $("sidebarEngineVal");
      if (!el) return;
      var coi = root.crossOriginIsolated ? "COI Aktif" : "COI Nonaktif";
      var gpu;
      if (gpuState === "ok") gpu = "WebGPU Tersedia";
      else if (gpuState === "no") gpu = "CPU WASM";
      else gpu = root.navigator && root.navigator.gpu ? "Memeriksa WebGPU" : "CPU WASM";
      el.textContent = gpu + " · " + coi;
    }
    syncEngineSidebar();

    /* ---------- 8. Public Studio API ---------- */
    root.VPStudio = {
      openResultsPanel: openResultsPanel,
      syncDock: syncDockVisibility,
      setWaveformSource: setWaveformSource,
      clearWaveform: clearWaveform,
      setMobilePane: setMobilePane,
      switchWorkspace: switchWorkspace,
      setEngineStatus: syncEngineSidebar,
      extractPeaksFromFloat32: extractPeaksFromFloat32,
      extractPeaksChunked: extractPeaksChunked
    };

    /* ---------- 9. Hash Routing on Initial Load & Hashchange ---------- */
    function applyHashRoute() {
      var h = String(root.location && root.location.hash || "").toLowerCase();
      if (h === "#library") switchWorkspace("library", false);
      else switchWorkspace("vocal", false);
    }
    applyHashRoute();
    root.addEventListener("hashchange", applyHashRoute);
  }

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})(typeof self !== "undefined" ? self : this);
