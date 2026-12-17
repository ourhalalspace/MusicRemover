# Security & Privacy Policy

## Local-First Privacy Architecture
Music Remover runs **100% locally in your browser**:
- Your audio and video files are **never uploaded** to any processing server.
- All decoding, AI inference, DSP, and audio/video export happen on your device.
- No analytics, tracking scripts, ads, or telemetry exist in this repository.
- **When internet access is used**: Only to load the static app from GitHub Pages on first visit, and (if you select an on-demand model) to download pinned `.onnx` weights directly from Hugging Face (`https://huggingface.co` / `https://*.hf.co`) with `credentials: "omit"`, `referrerPolicy: "no-referrer"`, exact byte-length verification, and SHA-256 verification.

## Security Controls
- Strict `Content-Security-Policy` meta tag (`script-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`).
- Zero inline `<script>` execution and zero `innerHTML`/`eval`/`new Function` in first-party code.
- Self-hosted ONNX Runtime Web (`ort/`) and MP3 encoder (`lib/lame.min.js`) — zero external executable CDNs.
- Isolated browser storage (`mr-app-*`, `mr-models-v1`, OPFS `musicremover-v1`, IndexedDB `musicremover-v1-fallback`, `localStorage` keys prefixed `musicremover-*`).
- Worker message envelope and payload validation.

## Reporting a Vulnerability
If you discover a security issue (e.g., XSS, unsafe file/container parsing, supply-chain tampering, or CSP bypass):
1. Do **not** open a public issue with exploit details.
2. Open a **GitHub Security Advisory** (private vulnerability reporting) in this repository: `https://github.com/taupik15/MusicRemover/security/advisories/new`.
3. Include affected file path(s), reproduction steps, and expected vs. actual behavior.
