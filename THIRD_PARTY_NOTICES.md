# Third-Party Notices & Model Provenance

Dokumen ini merangkum komponen perangkat lunak dan aset model pihak ketiga yang digunakan atau didistribusikan oleh **Music Remover**.

## 1. Runtime & Pustaka Bundel

| Komponen | Versi | Sumber Upstream | Lisensi | Catatan Atribusi |
|---|---|---|---|---|
| **ONNX Runtime Web** (`ort/*`) | `1.22.0` | https://github.com/microsoft/onnxruntime | MIT License | Copyright (c) Microsoft Corporation. Bundel lokal di `ort/`. |
| **lamejs** (`lib/lame.min.js`) | `1.2.1` | https://github.com/zhuker/lamejs | LGPL-3.0 | Port JavaScript dari encoder MP3 LAME. |
| **Outfit** (`fonts/outfit-*.woff2`) | Variable | https://github.com/Outfitio/Outfit-Font | SIL OFL 1.1 | Self-hosted WOFF2. |
| **Fraunces** (`fonts/fraunces-*.woff2`) | Variable | https://github.com/undercasetype/Fraunces | SIL OFL 1.1 | Self-hosted WOFF2. |
| **JetBrains Mono** (`fonts/jetbrains-mono-*.woff2`) | Variable | https://github.com/JetBrains/JetBrainsMono | SIL OFL 1.1 | Self-hosted WOFF2. |

## 2. Model AI Pemisah Vokal

### A. Dibundel di Repository (`models/`)

| Model di Aplikasi | Berkas | Sumber / Proyek Upstream | Status Lisensi & Catatan |
|---|---|---|---|
| **UVR 9482 fp16** | `models/UVR_MDXNET_9482.fp16.onnx` | Ultimate Vocal Remover / MDX-Net (`UVR_MDXNET_9482`) | Kode proyek UVR5 dirilis di bawah **MIT License**. Konversi FP16 berasal dari bobot `UVR_MDXNET_9482.onnx` (repo mirror `seanghay/uvr_models` tidak mencantumkan tag lisensi eksplisit di HuggingFace; tinjau ulang bila untuk distribusi komersial). |
| **UVR 9703 fp16** | `models/UVR_MDXNET_1_9703.fp16.onnx` | Ultimate Vocal Remover / MDX-Net (`UVR_MDXNET_1_9703`) | Proyek UVR5 dirilis di bawah **MIT License**. Konversi bobot FP16 tanpa klaim lisensi tambahan; tinjau ulang bila untuk penggunaan komersial. |
| **Kim Vocal 2 fp16** | `models/Kim_Vocal_2.fp16.onnx.part1` + `.part2` | Kim Vocal 2 / UVR MDX-Net (`Blane187/all_public_uvr_models`) | Repo HuggingFace `Blane187/all_public_uvr_models` mencantumkan tag **MIT License**. Berkas FP16 adalah hasil konversi bobot dan dipecah 2 bagian agar di bawah batas berkas GitHub. |

### B. Diunduh On-Demand dari HuggingFace (Commit SHA Immutable)

| Model di Aplikasi | Repository & Commit SHA | Tag Lisensi di HuggingFace |
|---|---|---|
| **Spleeter fp32** | `csukuangfj/sherpa-onnx-spleeter-2stems` @ `7001ba316a615cacddb3f9ef3ec416661a277e26` | Repo mirror tidak mencantumkan tag `license` di HuggingFace; proyek upstream Deezer Spleeter berlisensi **MIT License**. |
| **Spleeter fp16** | `csukuangfj/sherpa-onnx-spleeter-2stems-fp16` @ `93ba771920ade509f8cbd6825b1a90856c797e08` | Repo mirror tidak mencantumkan tag `license` di HuggingFace; proyek upstream Deezer Spleeter berlisensi **MIT License**. |
| **UVR 9482 (FP32)** | `seanghay/uvr_models` @ `6f4fc0cfb0717c9033ffed12471a53008f145b20` | Repo mirror tidak mencantumkan tag `license` di HuggingFace; proyek upstream UVR5 berlisensi **MIT License**. |
| **Kim Vocal 2 (FP32)** | `Blane187/all_public_uvr_models` @ `fddec39677560e41e3194f24a9e4c4cd32ef0e83` | `mit` (tercantum eksplisit pada metadata repo HuggingFace). |
