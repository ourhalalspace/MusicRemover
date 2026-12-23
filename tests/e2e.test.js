#!/usr/bin/env node
"use strict";

const assert = require("assert");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".onnx": "application/octet-stream",
  ".part1": "application/octet-stream",
  ".part2": "application/octet-stream",
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const filePath = path.resolve(ROOT, rel);
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function loadPlaywright() {
  const candidates = ["playwright", "/usr/local/lib/node_modules/playwright", "/usr/lib/node_modules/playwright"];
  for (const c of candidates) {
    try { return require(c); } catch (e) {}
  }
  try {
    const globalRoot = execSync("npm root -g", { encoding: "utf8" }).trim();
    return require(path.join(globalRoot, "playwright"));
  } catch (e) {
    throw new Error("Playwright not found. Install with: npm i -g playwright or npx playwright install chromium");
  }
}

async function run() {
  const { chromium } = loadPlaywright();
  const { server, port } = await startServer();
  const baseUrl = `http://127.0.0.1:${port}/`;
  const launchOpts = { headless: true };
  if (fs.existsSync("/usr/bin/chromium")) launchOpts.executablePath = "/usr/bin/chromium";

  const browser = await chromium.launch(launchOpts);
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const cspViolations = [];

    await page.route("**/*cloudflareinsights.com/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: "" }));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    await page.addInitScript(() => {
      window.__cspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => {
        window.__cspViolations.push(`${e.violatedDirective}: ${e.blockedURI}`);
      });
    });

    await page.goto(baseUrl + "?lang=id", { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    // Allow COI service worker reload if needed
    const isolated1 = await page.evaluate(() => self.crossOriginIsolated);
    if (!isolated1) {
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForTimeout(800);
    }

    const state = await page.evaluate(() => ({
      crossOriginIsolated: !!self.crossOriginIsolated,
      hasSAB: typeof SharedArrayBuffer === "function",
      hasCspMeta: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]'),
      hasModelFetcher: !!(window.MRModelFetcher && typeof window.MRModelFetcher.fetchPart === "function"),
      hasAv01: !!(window.Mp4Mux && window.Mp4Mux.VIDEO_OK.indexOf("av01") >= 0),
      hasApplySwUpdate: typeof window.__mrApplySwUpdate === "function",
      hasNormalizeBtn: !!document.getElementById("xnormBtn"),
      langFromQuery: window.MRI18n ? window.MRI18n.getLang() : "",
      overflowPx: document.documentElement.scrollWidth - window.innerWidth,
      cspViolations: window.__cspViolations || [],
    }));

    cspViolations.push(...state.cspViolations);
    assert.strictEqual(state.crossOriginIsolated, true, "crossOriginIsolated must be true");
    assert.strictEqual(state.hasSAB, true, "SharedArrayBuffer must be available");
    assert.strictEqual(state.hasCspMeta, true, "CSP meta tag must be present");
    assert.strictEqual(state.hasModelFetcher, true, "MRModelFetcher module must be loaded");
    assert.strictEqual(state.hasAv01, true, "Mp4Mux must support av01");
    assert.strictEqual(state.hasApplySwUpdate, true, "__mrApplySwUpdate must be exposed");
    assert.strictEqual(state.hasNormalizeBtn, true, "Normalize vocal volume button must exist");
    assert.strictEqual(state.langFromQuery, "id", "?lang=id must select Indonesian");
    assert(state.overflowPx <= 0, `Mobile 390px horizontal overflow detected: ${state.overflowPx}px`);
    assert.strictEqual(cspViolations.length, 0, `CSP violations: ${cspViolations.join("; ")}`);
    assert.strictEqual(pageErrors.length, 0, `Page errors: ${pageErrors.join("; ")}`);
    assert.strictEqual(consoleErrors.length, 0, `Console errors: ${consoleErrors.join("; ")}`);

    console.log("PASS: E2E COI=true, SAB=true, CSP=0 violations, MRModelFetcher=true, __mrApplySwUpdate=true, ?lang=id, mobile 390px overflow=0px");
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error("E2E FAILED:", err);
  process.exit(1);
});
