# Release Notes — Music Remover v1.1.0

**Release readiness**: `CONDITIONAL` (original source code is MIT-licensed and technically verified in CI; bundled `Kim_Vocal_2.fp16.onnx.part1`/`.part2` remains transparently flagged `BLOCKED / UNRESOLVED` per owner decision `DEC-004`, and physical iOS/Android/WebGPU verification remains `NOT TESTED`).

## Highlights
- Added MIT `LICENSE` scoped to original Music Remover code, plus full third-party license texts under `licenses/` (`MIT-onnxruntime.txt`, `LGPL-3.0.txt`, `GPL-3.0.txt`, and `OFL-1.1-*.txt`).
- Completed two-pass model provenance and FP32→FP16 validation audit (`docs/MODEL_PROVENANCE.md`, `docs/MODEL_CONVERSION.md`, `scripts/convert-model-fp32-to-fp16.py`, `scripts/verify-model-conversion.py`).
- Extracted `coi-bootstrap.js` and `app.js` from `index.html`, enabling a strict `script-src 'self'` Content Security Policy with zero build step.
- Added graceful `SW_UPDATED` messaging in `coi-serviceworker.js` and `aria-modal="true"` on all 3 dialogs.
- Added zero-dependency Node unit test suite (`tests/unit.test.js`), updated GitHub Actions CI, CycloneDX `docs/SBOM.json`, and bilingual OSS documentation (`README.md`, `README.id.md`).

## Suggested GitHub Repository Metadata (Manual Setup)
- **Description**: `100% client-side AI vocal & music remover PWA (WebGPU + WASM, ONNX Runtime Web, zero backend, GitHub Pages ready).`
- **Website**: `https://taupik15.github.io/MusicRemover/`
- **Topics**: `vocal-remover`, `music-remover`, `onnx-runtime-web`, `webgpu`, `wasm`, `audio-dsp`, `pwa`, `client-side`, `mdx-net`, `spleeter`, `offline-first`
- **Tag plan** (execute only after owner approval): `git tag -a v1.1.0 -m "Music Remover v1.1.0 — Open-source readiness, CSP & provenance"`
