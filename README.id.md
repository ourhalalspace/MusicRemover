# Music Remover v1.1.0

![CI](https://github.com/taupik15/MusicRemover/actions/workflows/ci.yml/badge.svg)
[![License: MIT (Code)](https://img.shields.io/badge/code%20license-MIT-blue.svg)](LICENSE)
![Zero Backend](https://img.shields.io/badge/backend-none%20(100%25%20local)-success)
![Zero Build](https://img.shields.io/badge/build-zero%20build%20static%20PWA-informational)

**Bahasa:** [English](README.md) | Bahasa Indonesia

Aplikasi web statis **pemisah vokal & musik berbasis AI (PWA)** yang berjalan **100% lokal di browser** menggunakan **ONNX Runtime Web** (`WebGPU` + `WASM` multi-thread). Tanpa server backend, tanpa build step, tanpa telemetri, dan file audio/video kamu tidak pernah diunggah ke mana pun.

**Demo Langsung:** [https://taupik15.github.io/MusicRemover/](https://taupik15.github.io/MusicRemover/)

## Fitur Utama
- **Input File Lokal & Batch**: Mendukung `MP4`, `MOV`, `M4A`, `MP3`, `WAV`, `AAC`, dan `FLAC` langsung dari perangkat, serta pemrosesan banyak file (Batch → `ZIP`).
- **7 Model AI ONNX**: 3 dibundel lokal di `models/` (turunan FP16 agar hemat ukuran & RAM) + 4 diunduh on-demand dari commit SHA Hugging Face immutable dengan verifikasi ukuran byte dan SHA-256.
- **Engine Inferensi Mandiri**: ONNX Runtime Web `1.22.0` (`ort/`), pool Worker DSP paralel (`dsp-pool.js`, `dsp-worker.js`, `pipeline.js`), fallback otomatis WebGPU → WASM, serta Content Security Policy ketat (`script-src 'self'`).
- **Ekspor Audio & Video Client-Side**:
  - **WAV**: PCM 16-bit stereo (44,1 kHz bawaan, atau 32 / 22,05 kHz).
  - **MP3**: Enkode offline lewat `lib/lame.min.js` lokal.
  - **AAC / M4A**: Lewat WebCodecs `AudioEncoder` bila didukung browser.
  - **MP4 / MOV**: Mengganti trek audio dengan vokal AAC tanpa encode ulang video asli (`mp4mux.js`).
- **PWA Siap Offline**: `coi-serviceworker.js` menyediakan isolasi COOP/COEP di GitHub Pages untuk `SharedArrayBuffer` / WASM multi-thread, menyimpan aset aplikasi di `mr-app-110`, dan bobot model di `mr-models-v1`.

## Perbandingan 7 Model

| Model | Presisi & Distribusi | Ukuran | Cocok Untuk | Status Lisensi |
|---|---|---:|---|---|
| **Spleeter fp32** *(default)* | FP32 · On-demand | 75 MB | Cepat & serbaguna di PC/Mac | `CONDITIONAL` |
| **Spleeter fp16** | Bobot FP16 · On-demand | 37,5 MB | Paling cepat & ringan untuk HP | `CONDITIONAL` |
| **UVR 9482** | FP32 · On-demand | 28,3 MB | Vokal lebih bersih (MDX-Net) | `CONDITIONAL` |
| **UVR 9482 fp16** | Turunan FP16 · Bundel | 14,2 MB | Unduhan kecil, vokal bersih (WebGPU) | `CONDITIONAL` |
| **UVR 9703 fp16** | Turunan FP16 · Bundel | 14,2 MB | Vokal jernih lagu pop/modern | `CONDITIONAL` |
| **Kim Vocal 2** | FP32 · On-demand | 63,7 MB | Detail tertinggi (RAM besar / PC) | `CONDITIONAL` |
| **Kim Vocal 2 fp16** | Turunan FP16 · Bundel (2 part) | 31,8 MB | Detail tinggi, setengah RAM FP32 | `BLOCKED` *(lihat notices)* |

Bukti provenance lengkap, SHA-256, validasi numerik FP32→FP16 (`SNR 31,67–39,76 dB`), dan status lisensi tersedia di [docs/MODEL_PROVENANCE.md](docs/MODEL_PROVENANCE.md) dan [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Deploy ke GitHub Pages
1. Upload seluruh isi repo (termasuk `models/`, `ort/`, `lib/`, `styles/`, `fonts/`, `icons/`, `licenses/`, dan `.nojekyll`) ke root repository GitHub.
2. Aktifkan **Settings → Pages → Deploy from a branch (`main` / `/ (root)`)**.
3. Buka `https://<username>.github.io/<nama-repo>/` melalui HTTPS agar service worker COOP/COEP aktif otomatis.

## Privasi & Mode Offline
- File audio/video kamu **tidak pernah meninggalkan perangkat**.
- Internet hanya dipakai untuk memuat aplikasi statis dan mengunduh model on-demand dari Hugging Face (`credentials: "omit"`, `referrerPolicy: "no-referrer"`).
- Setelah aset WASM dan model tersimpan di `mr-app-110` dan `mr-models-v1`, aplikasi bisa dipakai secara offline.

## Pengujian
```bash
node scripts/ci-check.js
node tests/unit.test.js
python3 -m py_compile scripts/convert-model-fp32-to-fp16.py scripts/verify-model-conversion.py
```
Lihat [docs/COMPATIBILITY_MATRIX.md](docs/COMPATIBILITY_MATRIX.md) untuk daftar lingkungan yang teruji di CI vs. `NOT TESTED` (iPhone Safari fisik, Metal WebGPU, Android Chrome).

## Lisensi
- Kode asli Music Remover: [MIT License](LICENSE).
- Library pihak ketiga, font, runtime & catatan model: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) dan folder [licenses/](licenses/).
