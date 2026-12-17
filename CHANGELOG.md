# Changelog

All notable changes to **Music Remover** are documented in this file. The project follows [Semantic Versioning](https://semver.org/).

## [1.1.0] — 2026-12-17

### Added
- **Root `LICENSE` (MIT)**: Scoped explicitly to original Music Remover source code, separate from third-party libraries, fonts, runtime binaries, and model weights.
- **Full Third-Party License Texts (`licenses/`)**: Added `MIT-onnxruntime.txt`, `LGPL-3.0.txt`, `GPL-3.0.txt`, `OFL-1.1-Outfit.txt`, `OFL-1.1-Fraunces.txt`, and `OFL-1.1-JetBrainsMono.txt`.
- **Model Provenance & Conversion Documentation**: Added `docs/MODEL_PROVENANCE.md` (with second-pass primary-source licensing evidence and forensic weight validation) and `docs/MODEL_CONVERSION.md`.
- **Development-Time ONNX Utilities**: Added `scripts/convert-model-fp32-to-fp16.py` and `scripts/verify-model-conversion.py`.
- **Strict Content Security Policy (CSP)**: Deployed `script-src 'self'` (no `'unsafe-inline'`), `worker-src 'self' blob:`, `object-src 'none'`, and `connect-src 'self' https://huggingface.co https://*.hf.co blob:`.
- **Modular Classic Scripts**: Extracted `coi-bootstrap.js` and `app.js` from `index.html` while preserving zero-build static GitHub Pages deployment.
- **Zero-Dependency Unit Tests**: Added `tests/unit.test.js` covering `models-config.js`, `zip.js`, `exporter.js`, `mobile.js`, `convenience.js`, `pipeline.js`, `vp-diag.js`, and license files.
- **Open-Source Governance & Bilingual Docs**: Added English primary `README.md`, Indonesian `README.id.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, `DECISIONS.md`, `docs/COMPATIBILITY_MATRIX.md`, `docs/SBOM.json`, `docs/RELEASE_NOTES_v1.1.0.md`, and `.github/ISSUE_TEMPLATE/`.

### Changed
- **Service Worker Lifecycle (`coi-serviceworker.js`)**: Precaches `coi-bootstrap.js` and `app.js`; broadcasts `SW_UPDATED` messages to open clients without forcing mid-job reloads.
- **Accessibility**: Added `aria-modal="true"` to `#guideDialog`, `#settingsDialog`, and `#perfDialog` (with existing skip-to-content link verified).
- **CI Workflow (`.github/workflows/ci.yml`)**: Added `concurrency` control, `node tests/unit.test.js`, and Python `py_compile` checks.
- **Version Synchronization**: Bumped `VERSION.txt`, `ASSET_V`, `?v=`, worker fallbacks, and file headers to `1.1.0` / `110`.
- **Bundled Model Decision**: Preserved `models/Kim_Vocal_2.fp16.onnx.part1` + `.part2` per owner decision for low-RAM devices, explicitly documented as `BLOCKED / UNRESOLVED` regarding upstream community weight licensing.

### Removed
- Removed 6 redundant `.gitkeep` placeholder files (`icons/`, `lib/`, `models/`, `ort/`, `scripts/`, `styles/`).

## [1.0.1] — 2026-12-16
- Isolated model cache namespace to `mr-models-v1` and removed legacy cross-repo cache deletions.
- Pinned all 4 remote Hugging Face models to immutable 40-character commit SHA URLs with byte-length and SHA-256 verification.
- Removed external CDN fallbacks (`ort/*` and `lib/lame.min.js` are fully self-hosted).
- Added strict worker payload validation, MP3 chunk coalescing, WAV header fast-path validation, and model-aware cancellation watchdogs.
- Added iPhone Safari background warnings, in-app browser banner, per-model cache management, and `@layer` CSS architecture (zero `!important`).
- Added initial `THIRD_PARTY_NOTICES.md`, `models-config.js`, `scripts/ci-check.js`, and `.github/workflows/ci.yml`.
