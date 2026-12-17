# Contributing to Music Remover

Thank you for contributing! Music Remover is a **zero-build, zero-backend, local-first** web application designed to run directly on GitHub Pages.

## Core Principles
1. **No backend required**: All audio/video decoding, AI inference, DSP, and export must stay 100% client-side.
2. **Zero mandatory build step**: Keep JavaScript as classic browser scripts (compatible with Node CommonJS for unit tests where applicable). Do not introduce React, Vite, Webpack, or heavy bundlers.
3. **Preserve privacy**: Never add analytics, telemetry, ads, or external CDNs for executable code.
4. **Honest licensing & provenance**: Never bundle new model weights without verified redistribution rights and provenance records in `THIRD_PARTY_NOTICES.md` and `docs/MODEL_PROVENANCE.md`.

## Local Development
Because WebGPU and multi-thread WASM require `COOP`/`COEP` headers, serve the repository over `http://localhost` (e.g., `python3 -m http.server 8080`).

## Running Checks Before Opening a Pull Request
```bash
node scripts/ci-check.js
node tests/unit.test.js
python3 -m py_compile scripts/convert-model-fp32-to-fp16.py scripts/verify-model-conversion.py
```

## Versioning & Asset Cache Busting
When modifying cached JS/CSS files, bump `VERSION.txt`, `ASSET_V` in `coi-bootstrap.js`, and all `?v=` query strings together (CI Check 6 verifies consistency).

## Submitting Changes
- Keep pull requests small, focused, and clearly described.
- State which browsers/devices you actually tested (and mark untested platforms clearly).
- By contributing original code, you agree that your contribution is licensed under the repository's [MIT License](LICENSE).
