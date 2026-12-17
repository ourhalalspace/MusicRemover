# Music Remover v1.1.0

![CI](https://github.com/taupik15/MusicRemover/actions/workflows/ci.yml/badge.svg)
[![License: MIT (Code)](https://img.shields.io/badge/code%20license-MIT-blue.svg)](LICENSE)
![Zero Backend](https://img.shields.io/badge/backend-none%20(100%25%20local)-success)
![Zero Build](https://img.shields.io/badge/build-zero%20build%20static%20PWA-informational)

**Languages:** English | [Bahasa Indonesia](README.id.md)

A **100% client-side AI vocal and music remover** (Progressive Web App) running directly in your browser using **ONNX Runtime Web** (`WebGPU` + multi-thread `WASM`). No backend server, no build step, no telemetry, and no user audio/video files are ever uploaded.

**Live Demo:** [https://taupik15.github.io/MusicRemover/](https://taupik15.github.io/MusicRemover/)

## Key Features
- **Local File & Batch Import**: Supports `MP4`, `MOV`, `M4A`, `MP3`, `WAV`, `AAC`, and `FLAC` from your device, with batch processing exported to a streaming store-mode `ZIP`.
- **7 ONNX Vocal-Separation Models**: 3 bundled locally in `models/` (FP16 derivatives for smaller downloads and lower RAM) + 4 fetched on-demand from pinned 40-character Hugging Face commit SHAs with byte-length and SHA-256 verification.
- **Self-Hosted Inference & Audio Pipeline**: Bundled ONNX Runtime Web `1.22.0` (`ort/`), dual-worker persistent DSP pool (`dsp-pool.js`, `dsp-worker.js`, `pipeline.js`), automatic WebGPU → WASM fallback, and strict `script-src 'self'` Content Security Policy.
- **Client-Side Audio & Video Export**:
  - **WAV**: 16-bit stereo PCM (44.1 kHz default, or 32 / 22.05 kHz).
  - **MP3**: Encoded offline via self-hosted `lib/lame.min.js`.
  - **AAC / M4A**: Encoded via WebCodecs `AudioEncoder` when supported by your browser.
  - **MP4 / MOV**: Replaces the audio track with vocal AAC without re-encoding the video stream (`mp4mux.js`).
- **Offline-Ready PWA**: `coi-serviceworker.js` provides COOP/COEP isolation on GitHub Pages for `SharedArrayBuffer` / multi-thread WASM, caches app assets (`mr-app-110`), and stores model weights in `mr-models-v1`.

## Model Comparison

| Model | Precision & Delivery | Size | Best For | License Status |
|---|---|---:|---|---|
| **Spleeter fp32** *(default)* | FP32 · On-demand | 75 MB | Fast general separation on PC/Mac | `CONDITIONAL` |
| **Spleeter fp16** | FP16 weights · On-demand | 37.5 MB | Fastest & lightest for phones | `CONDITIONAL` |
| **UVR 9482** | FP32 · On-demand | 28.3 MB | Cleaner vocals (MDX-Net) | `CONDITIONAL` |
| **UVR 9482 fp16** | FP16 derivative · Bundled | 14.2 MB | Compact, clean vocals (WebGPU) | `CONDITIONAL` |
| **UVR 9703 fp16** | FP16 derivative · Bundled | 14.2 MB | Clear pop/modern vocals (WebGPU) | `CONDITIONAL` |
| **Kim Vocal 2** | FP32 · On-demand | 63.7 MB | Highest detail (high RAM / PC) | `CONDITIONAL` |
| **Kim Vocal 2 fp16** | FP16 derivative · Bundled (2 parts) | 31.8 MB | High detail at half FP32 RAM | `BLOCKED` *(see notices)* |

Full provenance, SHA-256 hashes, FP32→FP16 numerical validation (`SNR 31.67–39.76 dB`), and licensing evidence are documented in [docs/MODEL_PROVENANCE.md](docs/MODEL_PROVENANCE.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Architecture Overview
- **Zero-build classic scripts**: `index.html` loads `coi-bootstrap.js`, `models-config.js`, `app.js`, `studio-ui.js`, and focused DSP/export modules (`dsp.js`, `spleeter-stages.js`, `dsp-pool.js`, `pipeline.js`, `exporter.js`, `mp4mux.js`, `vp9webm.js`, `zip.js`, `mobile.js`, `convenience.js`).
- **Workers**: `worker.js` (ONNX inference), `dsp-worker.js` (stateless STFT/ISTFT), `encoder.js` (MP3 encoding).
- **Local storage isolation**: Cache Storage `mr-app-*` & `mr-models-v1`, OPFS `musicremover-v1` (with IndexedDB `musicremover-v1-fallback`), and `localStorage` keys prefixed `musicremover-*`.

## Deployment (GitHub Pages)
1. Upload the repository contents (including `models/`, `ort/`, `lib/`, `styles/`, `fonts/`, `icons/`, `licenses/`, and `.nojekyll`) to the root of a GitHub repository.
2. Enable **Settings → Pages → Deploy from a branch (`main` / `/ (root)`)**.
3. Open `https://<username>.github.io/<repo>/` over HTTPS so the COOP/COEP service worker activates.

## Privacy & Offline Usage
- Your audio and video files **never leave your device**.
- Network access is used only to load the static app and (when you pick an on-demand model) to fetch pinned `.onnx` files directly from Hugging Face (`credentials: "omit"`, `referrerPolicy: "no-referrer"`).
- After running once online (or preparing a model + WASM runtime), the app works offline using cached assets in `mr-app-110` and `mr-models-v1`.

## Testing & Verification
```bash
node scripts/ci-check.js
node tests/unit.test.js
python3 -m py_compile scripts/convert-model-fp32-to-fp16.py scripts/verify-model-conversion.py
```
See [docs/COMPATIBILITY_MATRIX.md](docs/COMPATIBILITY_MATRIX.md) for what is verified in CI vs. marked `NOT TESTED` (physical iPhone Safari, Metal WebGPU, Android Chrome).

## Troubleshooting
- **Slow processing / single-thread WASM**: Open in Safari or Chrome instead of an in-app WebView (Instagram/TikTok/Telegram) so COOP/COEP isolation enables multi-thread WASM and WebGPU.
- **Mobile tab reloads on large files**: Keep the tab in the foreground, prefer FP16 models (`UVR 9482 fp16`, `UVR 9703 fp16`, `Spleeter fp16`), and clear unused cached models in the Performance panel.
- **Offline model missing**: Reconnect once to download and verify the selected model into `mr-models-v1`.

## License & Documentation
- Original Music Remover source code: [MIT License](LICENSE).
- Third-party libraries, fonts, runtime binaries & model notices: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [licenses/](licenses/).
- More docs: [CHANGELOG.md](CHANGELOG.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [SUPPORT.md](SUPPORT.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [DECISIONS.md](DECISIONS.md) · [docs/MODEL_CONVERSION.md](docs/MODEL_CONVERSION.md) · [docs/SBOM.json](docs/SBOM.json)
