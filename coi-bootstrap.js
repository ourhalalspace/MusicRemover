/* Music Remover v1.1.0 — COOP/COEP Service Worker Bootstrap & Safe Update Controller.
 * Extracted from index.html so strict Content-Security-Policy (no 'unsafe-inline' scripts) works cleanly. */
var ASSET_V = "109";
(function () {
  "use strict";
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
  var swRegistration = null;
  var applyingUpdate = false;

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

  /* Safe user-triggered Service Worker update (avoids mid-job controller swaps). */
  window.__mrApplySwUpdate = function () {
    if (applyingUpdate) return;
    applyingUpdate = true;
    var waiting = swRegistration && swRegistration.waiting;
    if (waiting) {
      try {
        waiting.postMessage({ type: "SKIP_WAITING" });
        setTimeout(function () { location.reload(); }, 600);
        return;
      } catch (e) {}
    }
    location.reload();
  };

  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (applyingUpdate) {
      location.reload();
      return;
    }
    if (hadController) notifyPwaUpdate();
  });

  navigator.serviceWorker.register(workerUrl).then(function (registration) {
    swRegistration = registration;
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
})();
