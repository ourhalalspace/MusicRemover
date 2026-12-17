/* Isolasi COOP/COEP untuk Music Remover standalone (WebGPU & SharedArrayBuffer WASM threads). */
/* Satu-satunya konstanta versi aset lokal. Semua ?v= pada skrip lokal harus sama dengan nilai ini (diperiksa tes). */
var ASSET_V = "110";
(function () {
  if (window.top !== window.self) return;
  if (!("serviceWorker" in navigator) || !self.isSecureContext) return;

  if (/[?&]nocoi(?:=1)?(?:&|$)/.test(location.search)) {
    navigator.serviceWorker.getRegistrations().then(function (registrations) {
      return Promise.all(registrations.map(function (registration) { return registration.unregister(); }));
    }).then(function () {
      try {
        if (self.crossOriginIsolated && !sessionStorage.getItem("mr-nocoi-reloaded")) {
          sessionStorage.setItem("mr-nocoi-reloaded", "1");
          location.reload();
        }
      } catch (error) {}
    });
    return;
  }

  var workerUrl = "coi-serviceworker.js?v=" + ASSET_V;
  var reloadKey = "mr-coi-reloaded-v" + ASSET_V;
  var hadController = !!navigator.serviceWorker.controller;

  function notifyPwaUpdate() {
    window.__vpUpdatePending = true;
    if (typeof window.__vpShowUpdateBanner === "function") window.__vpShowUpdateBanner();
  }

  function reloadOnce() {
    if (self.crossOriginIsolated && hadController) {
      notifyPwaUpdate();
      return;
    }
    try {
      if (sessionStorage.getItem(reloadKey)) {
        notifyPwaUpdate();
        return;
      }
      sessionStorage.setItem(reloadKey, "1");
    } catch (error) {
      notifyPwaUpdate();
      return;
    }
    location.reload();
  }

  function watchActivation(worker) {
    if (!worker) return;
    if (worker.state === "activated") {
      reloadOnce();
      return;
    }
    worker.addEventListener("statechange", function () {
      if (worker.state === "activated") reloadOnce();
      else if (worker.state === "installed" && navigator.serviceWorker.controller) notifyPwaUpdate();
    });
  }

  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (hadController) notifyPwaUpdate();
  });

  navigator.serviceWorker.register(workerUrl).then(function (registration) {
    if (registration.installing) watchActivation(registration.installing);
    if (registration.waiting) {
      if (hadController) notifyPwaUpdate();
      else watchActivation(registration.waiting);
    }
    registration.addEventListener("updatefound", function () {
      watchActivation(registration.installing);
    });

    if (registration.active && !registration.installing && !navigator.serviceWorker.controller) {
      reloadOnce();
    }
  }).catch(function (error) {
    console.warn("coi", error);
  });

  if (navigator.serviceWorker && typeof navigator.serviceWorker.addEventListener === "function") {
    navigator.serviceWorker.addEventListener("message", function (ev) {
      if (ev && ev.data && ev.data.type === "SW_UPDATED") {
        window.__mrSwUpdatedVersion = String(ev.data.version || "");
        try { window.dispatchEvent(new CustomEvent("mr:sw-updated", { detail: { version: window.__mrSwUpdatedVersion } })); } catch (e) {}
      }
    });
  }
})();
