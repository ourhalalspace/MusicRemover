/* Music Remover v1.1.0 — Isolated OPFS & IndexedDB Fallback Storage Module.
 * Classic browser + Node CommonJS compatible (zero build step). */
(function (root) {
  "use strict";

  var OPFS_DIR = "musicremover-v1";
  var FALLBACK_DB_NAME = "musicremover-v1-fallback";
  var FALLBACK_STORE = "pieces";
  var dbPromise = null;

  function openFallbackDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (typeof indexedDB === "undefined" || !indexedDB) {
        dbPromise = null;
        reject(new Error("IndexedDB tidak tersedia."));
        return;
      }
      var req = indexedDB.open(FALLBACK_DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(FALLBACK_STORE)) db.createObjectStore(FALLBACK_STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { dbPromise = null; reject(req.error || new Error("IndexedDB gagal dibuka.")); };
    });
    return dbPromise;
  }

  function fallbackDbRequest(mode, action, key, value) {
    return openFallbackDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(FALLBACK_STORE, mode);
        var store = tx.objectStore(FALLBACK_STORE);
        var req;
        if (action === "put") req = store.put(value, key);
        else if (action === "get") req = store.get(key);
        else if (action === "clear") req = store.clear();
        else { reject(new Error("Aksi IndexedDB tidak dikenal: " + action)); return; }
        var result;
        req.onsuccess = function () { result = req.result; };
        req.onerror = function () { reject(req.error || new Error("IndexedDB gagal.")); };
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error || new Error("Transaksi IndexedDB gagal.")); };
        tx.onabort = function () { reject(tx.error || new Error("Transaksi IndexedDB dibatalkan.")); };
      });
    });
  }

  async function clearOpfsDir() {
    try {
      if (typeof navigator !== "undefined" && navigator.storage && typeof navigator.storage.getDirectory === "function") {
        var dirRoot = await navigator.storage.getDirectory();
        await dirRoot.removeEntry(OPFS_DIR, { recursive: true });
      }
    } catch (e) {}
  }

  var api = {
    OPFS_DIR: OPFS_DIR,
    FALLBACK_DB_NAME: FALLBACK_DB_NAME,
    openFallbackDb: openFallbackDb,
    fallbackDbRequest: fallbackDbRequest,
    clearOpfsDir: clearOpfsDir
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MRStorage = api;
})(typeof self !== "undefined" ? self : this);
