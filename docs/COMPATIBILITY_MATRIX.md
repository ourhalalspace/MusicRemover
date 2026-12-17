# Compatibility Matrix

This matrix strictly separates environments actually verified in automated CI/local testing from target devices that require manual testing. We never claim a platform passed unless it was explicitly tested.

| Environment | Engine / Backend | Status | Notes |
|---|---|---|---|
| **Node.js 22 (Ubuntu CI)** | Static checks, DSP math, unit tests, ONNX metadata | **VERIFIED** | Executed on every push/PR via `.github/workflows/ci.yml`. |
| **Python 3.11 + ONNX Runtime 1.32.0 (x86 CPU)** | Controlled FP32 vs. FP16 synthetic inference | **VERIFIED** | All 3 UVR pairs (`u9482`, `u9703`, `kim`): `SNR 31.67–39.76 dB`, zero `NaN`/`Inf`. |
| **Desktop Chromium (WASM)** | Headless smoke tests (UI, SW, import/export) | **CONDITIONAL** | Requires manual re-run on live GitHub Pages URL after each release upload. |
| **iPhone Safari (iOS 17+/18+)** | WebGPU (Metal) / 1-thread WASM, hardware AAC, safe-area | **NOT TESTED** | Physical device verification required before claiming full iOS parity. |
| **Android Chrome** | WebGPU (Vulkan) / multi-thread WASM, OPFS/IDB | **NOT TESTED** | Physical device verification required. |
| **Desktop Safari (macOS)** | WebGPU / WASM, WebCodecs AAC | **NOT TESTED** | Manual macOS Safari verification required. |
| **Desktop Firefox** | WASM multi-thread (`SharedArrayBuffer` via COOP/COEP) | **NOT TESTED** | Manual Firefox verification required. |
| **In-App Browsers (Instagram, TikTok, Telegram)** | Restricted WebView / 1-thread WASM fallback | **NOT TESTED** | Dismissible `#inAppBanner` guides users to open in Safari/Chrome. |
