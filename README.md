# Music Remover v1.0.1 — Standalone Local Vocal Studio

Aplikasi web statis **khusus pemisah vokal & musik (Music / Vocal Remover)** yang berjalan **100% lokal di browser** tanpa server backend, tanpa impor tautan/link, dan tanpa build step (siap langsung di-upload ke GitHub Pages).

## Fitur Utama
- **Input File Lokal & Batch**: Mendukung file audio/video langsung dari perangkat (`MP4`, `MOV`, `M4A`, `MP3`, `WAV`, `AAC`, `FLAC`) serta pemrosesan banyak file sekaligus (Batch → ZIP).
- **5 Konfigurasi Model AI ONNX (2 Dibundel di Repo + 3 Unduh On-Demand dari HuggingFace)**:
  - **Tersedia di paket aplikasi (`models/`)**:
    1. `UVR 9482 fp16` (`models/UVR_MDXNET_9482.fp16.onnx`, 14,2 MB)
    2. `UVR 9703 fp16` (`models/UVR_MDXNET_1_9703.fp16.onnx`, 14,2 MB)
  - **Diunduh on-demand dari HuggingFace (URL commit SHA immutable + verifikasi ukuran & SHA-256)**:
    3. `Spleeter fp32` (default bawaan, 75 MB — `csukuangfj/sherpa-onnx-spleeter-2stems`)
    4. `Spleeter fp16` (37,5 MB — `csukuangfj/sherpa-onnx-spleeter-2stems-fp16`)
    5. `UVR 9482` FP32 (28,3 MB — `seanghay/uvr_models`)
  - Model baru berstatus **siap offline** setelah diunduh/diambil, lolos verifikasi SHA-256, dan tersimpan di cache browser (`mr-models-v1`).
- **Engine Inferensi Lokal**: ONNX Runtime Web `1.22.0` (`WebGPU` + `WASM` multi-thread) dibundel di `ort/`, dengan in-place Wiener mask Spleeter, background DSP Worker (`dsp-pool.js` / `dsp-worker.js`), dan auto-fallback WebGPU → WASM tanpa menurunkan presisi model.
- **Ekspor Audio & Video Client-Side**:
  - `WAV`: PCM 16-bit stereo (44,1 kHz bawaan, atau resample ke 32 / 22,05 kHz).
  - `MP3`: Kompresi lossy client-side via `lib/lame.min.js` lokal (offline).
  - `AAC / M4A`: Kompresi lossy via WebCodecs `AudioEncoder` (bila didukung browser).
  - `MP4 / MOV`: Mengganti trek audio dengan vokal AAC tanpa encode ulang trek video asli.
- **Liquid Glass Spatial UI & PWA**: Tampilan terang/gelap modern ala iOS 26 dengan navigasi 2-tab (`Studio` & `Library`), Media Library lokal, dan isolasi COOP/COEP (`coi-serviceworker.js` cache `mr-app-101`).

## Cara Upload ke GitHub Pages
1. Upload seluruh isi repository ini ke root repository GitHub (pastikan folder `models/`, `ort/`, `lib/`, `styles/`, `fonts/`, `icons/` berada di root bersama `index.html`).
2. Aktifkan **Settings → Pages → Deploy from a branch (`main` / `root`)**.
3. Buka URL GitHub Pages (`https://<username>.github.io/<nama-repo>/`). Service Worker COOP/COEP akan aktif otomatis untuk membuka akselerasi multi-thread WASM & WebGPU.
4. Untuk penggunaan offline penuh, jalankan minimal satu kali proses (atau klik *Siapkan model*) saat online agar runtime WASM (`ort/*.wasm`) dan model pilihan tersimpan di cache perangkat.

## Lisensi & Atribusi Pihak Ketiga
Lihat [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) untuk daftar lengkap komponen pihak ketiga, sumber upstream, dan catatan lisensi model.
