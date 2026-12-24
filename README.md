# Music Remover v1.1.0 — Standalone Local Vocal Studio

Aplikasi web statis **khusus pemisah vokal & musik (Music / Vocal Remover)** yang berjalan **100% lokal di browser** tanpa server backend, tanpa impor tautan/link, dan tanpa build step (siap langsung di-upload ke GitHub Pages).

## Fitur Utama
- **Input File Lokal & Batch**: Mendukung file audio/video langsung dari perangkat (`MP4`, `MOV`, `M4A`, `MP3`, `WAV`, `AAC`, `FLAC`) serta pemrosesan banyak file sekaligus (Batch → ZIP).
- **5 Konfigurasi Model AI ONNX (2 Dibundel di Repo + 3 Unduh On-Demand dari HuggingFace)**:
  - **Tersedia di paket aplikasi (`models/`)**:
    1. `UVR 9482 fp16` (`models/UVR_MDXNET_9482.fp16.onnx`, 14,2 MB)
    2. `UVR 9703 fp16` (`models/UVR_MDXNET_1_9703.fp16.onnx`, 14,2 MB)
  - **Diunduh on-demand dari HuggingFace (URL commit SHA immutable + verifikasi ukuran & SHA-256 via `model-fetcher.js`)**:
    3. `Spleeter fp32` (default bawaan, 75 MB — `csukuangfj/sherpa-onnx-spleeter-2stems`)
    4. `Spleeter fp16` (37,5 MB — `csukuangfj/sherpa-onnx-spleeter-2stems-fp16`)
    5. `UVR 9482` FP32 (28,3 MB — `seanghay/uvr_models`)
  - Model baru berstatus **siap offline** setelah diunduh/diambil, lolos verifikasi SHA-256, dan tersimpan di cache browser (`mr-models-v1`).
- **Engine Inferensi Lokal & Keamanan**: ONNX Runtime Web `1.22.0` (`WebGPU` + `WASM` multi-thread) dibundel di `ort/`, dengan in-place Wiener mask Spleeter, background DSP Worker (`dsp-pool.js` / `dsp-worker.js`), Content Security Policy (`index.html` + `coi-bootstrap.js`), dan auto-fallback WebGPU → WASM tanpa menurunkan presisi model.
- **Ekspor Audio & Video Client-Side**:
  - `WAV`: PCM 16-bit stereo (44,1 kHz bawaan, atau resample ke 32 / 22,05 kHz).
  - `MP3`: Kompresi lossy client-side via `lib/lame.min.js` lokal (offline).
  - `AAC / M4A`: Kompresi lossy via WebCodecs `AudioEncoder` (bila didukung browser).
  - `MP4 / MOV`: Mengganti trek audio dengan vokal AAC tanpa encode ulang trek video asli, dilengkapi tombol **Normalisasi Volume Vokal** & **Simpan ke Galeri / Bagikan** (Web Share API di HP).
- **Liquid Glass Spatial UI & PWA**: Tampilan terang/gelap modern, navigasi 2-tab (`Studio` & `Library`), Media Library lokal, dukungan link `?lang=id` / `?lang=en`, serta isolasi COOP/COEP (`coi-serviceworker.js` cache `mr-app-111`).

## Privasi
- File audio & video diproses **100% lokal di perangkat** dan tidak pernah diunggah ke server mana pun.
- Situs menggunakan Cloudflare Web Analytics tanpa cookie (*cookieless*) semata-mata untuk statistik kunjungan halaman agregat.

## Lisensi & Atribusi Pihak Ketiga
Lihat [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) untuk daftar lengkap komponen pihak ketiga, sumber upstream, dan catatan lisensi model.
