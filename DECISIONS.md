# Engineering & Governance Decision Log

| ID | Date | Decision | Rationale | Status |
|---|---|---|---|---|
| DEC-001 | 2026-12-16 | Keep zero-build, zero-backend static GitHub Pages architecture | Guarantees local-first privacy, zero server cost, and simple maintenance without React/Vite/Webpack. | Approved |
| DEC-002 | 2026-12-16 | Isolate caches (`mr-models-v1`, `mr-app-*`) and pin HF URLs to 40-char commit SHAs | Prevents cross-repo cache deletion on shared GitHub Pages origins and guarantees supply-chain integrity. | Implemented |
| DEC-003 | 2026-12-17 | License original Music Remover source code under **MIT License** | Owner confirmed MIT strictly scoped to original code, excluding `ort/`, `lib/`, `fonts/`, and model weights. | Approved & Implemented |
| DEC-004 | 2026-12-17 | **Keep `Kim Vocal 2 fp16` bundled** (`models/Kim_Vocal_2.fp16.onnx.part1`/`.part2`) | Owner explicitly requested keeping it so low-RAM devices unable to run `Kim Vocal 2 fp32` can still use it. Licensing status remains transparently documented as `BLOCKED / UNRESOLVED` in `docs/MODEL_PROVENANCE.md` and `THIRD_PARTY_NOTICES.md`. | Approved (Risk Disclosed) |
| DEC-005 | 2026-12-17 | Extract inline `<script>` blocks into `coi-bootstrap.js` and `app.js` | Enables strict `script-src 'self'` CSP meta tag without altering runtime behavior or adding a build step. | Implemented |
| DEC-006 | 2026-12-17 | Preserve honest `NOT TESTED` markers for physical iOS Safari, Metal WebGPU, and Android Chrome | CI runs Node 22 + Python ORT CPU only; mobile WebGPU/AAC claims require physical device tests. | Active |
