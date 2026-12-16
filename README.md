# Music Remover v1.0.0 — Standalone Local Vocal Studio

Aplikasi web statis **khusus pemisah vokal & musik (Music / Vocal Remover)** yang berjalan **100% lokal di browser** tanpa server backend, tanpa impor tautan/link, dan tanpa build step (siap langsung di-upload ke GitHub Pages).

## Fitur Utama
- **Input File Lokal & Batch**: Mendukung file audio/video langsung dari perangkat (`MP4`, `MOV`, `M4A`, `MP3`, `WAV`, `AAC`, `FLAC`) serta pemrosesan banyak file sekaligus (Batch → ZIP).
- **7 Model AI ONNX Lokal**: Spleeter (`fp32` / `fp16`), UVR 9482 (`fp32` / `fp16`), UVR 9703 (`fp16`), dan Kim Vocal 2 (`fp32` / `fp16`) dengan ONNX Runtime Web (`WebGPU` + `WASM` multi-thread).
- **Zero-Loss Engine Optimization**: In-place Wiener mask Spleeter (-50% RAM worker), PCM Int16 packing di background DSP Worker, adaptive GPU pacing Safari/Metal, dan auto-fallback WebGPU → WASM yang aman.
- **Ekspor Audio & Video Client-Side**: Ekspor `WAV`, `MP3`, `M4A/AAC`, atau gabungkan hasil vokal kembali ke video asli (`MP4`/`MOV`) tanpa re-encode trek video.
- **Liquid Glass Spatial UI**: Tampilan terang/gelap modern ala iOS 26 dengan navigasi 2-tab (`Studio` & `Library`), Media Library lokal, dan dukungan PWA offline (`coi-serviceworker.js` untuk isolasi COOP/COEP).

## Cara Upload ke Repository GitHub Baru
1. Buat repository baru di GitHub (mis. `music-remover`).
2. Ekstrak seluruh isi arsip ini ke root repository tersebut (pastikan folder `models/`, `ort/`, `lib/`, `styles/`, `fonts/`, `icons/` berada di root bersama `index.html`).
3. Push ke branch `main`, lalu aktifkan **Settings → Pages → Deploy from a branch (`main` / `root`)**.
4. Buka URL GitHub Pages (`https://<username>.github.io/<nama-repo>/`). Service Worker COOP/COEP akan aktif otomatis untuk membuka akselerasi multi-thread WASM & WebGPU.
