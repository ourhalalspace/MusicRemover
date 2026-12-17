# Third-Party Notices & Model Provenance

This document summarizes third-party software libraries, fonts, runtime binaries, and AI separation models used or referenced by **Music Remover**. For full technical provenance, forensic weight comparisons, and numerical validation results, see [docs/MODEL_PROVENANCE.md](docs/MODEL_PROVENANCE.md) and [docs/MODEL_CONVERSION.md](docs/MODEL_CONVERSION.md).

---

## 1. Bundled Runtime, Libraries & Fonts

| Component | Version | Upstream Source | License | Attribution & Compliance Notes |
|---|---|---|---|---|
| **ONNX Runtime Web** (`ort/*`) | `1.22.0` | https://github.com/microsoft/onnxruntime | MIT License | Copyright (c) Microsoft Corporation. Bundled locally in `ort/` (WebGPU + WASM runtimes). Full MIT license text required for release packaging. |
| **lamejs** (`lib/lame.min.js`) | `1.2.1` | https://github.com/zhuker/lamejs | LGPL-3.0 | JavaScript port of LAME 3.98.4 MP3 encoder (Copyright (c) Mark Taylor, Takehiro Tominaga, Robert Hegemann, Gabriel Bouvigne, Alex Zhukov). Loaded as a standalone replaceable script via `importScripts()` in `encoder.js`. Full GPL-3.0 + LGPL-3.0 texts and corresponding source reference required for release packaging. |
| **Outfit** (`fonts/outfit-latin-wght-normal.woff2`) | Variable | https://github.com/Outfitio/Outfit-Font | SIL OFL 1.1 | Self-hosted WOFF2. Full SIL OFL 1.1 text required for release packaging. |
| **Fraunces** (`fonts/fraunces-latin-wght-normal.woff2`) | Variable | https://github.com/undercasetype/Fraunces | SIL OFL 1.1 | Self-hosted WOFF2. Full SIL OFL 1.1 text required for release packaging. |
| **JetBrains Mono** (`fonts/jetbrains-mono-latin-wght-normal.woff2`) | Variable | https://github.com/JetBrains/JetBrainsMono | SIL OFL 1.1 | Self-hosted WOFF2. Full SIL OFL 1.1 text required for release packaging. |

---

## 2. AI Vocal Separation Models

> **Important License Boundary**: An upstream repository's MIT source-code license does **not** automatically cover trained model weights or grant permission to redistribute converted derivative weights. Models marked **UNRESOLVED / BLOCKED** below have not had weight-redistribution permission independently confirmed.

### A. Locally Converted FP16 Derivatives (Currently Bundled in `models/`)

For each bundled FP16 file below:

> *The FP16 variant is a locally generated reduced-precision derivative of the upstream FP32 model. It was not downloaded from the upstream source and was not independently trained. Its redistribution is subject to the applicable licensing terms governing the original model.*

1. **UVR 9482 fp16 (`u9482_16`)**
   - **Converted FP16 File**: `models/UVR_MDXNET_9482.fp16.onnx` (`14,871,124` bytes, SHA-256: `9589279000cfd99067dfe5e66057156f64201899306d89d866c9538735d50be0`)
   - **Original Upstream FP32 File**: `UVR_MDXNET_9482.onnx` (`29,704,436` bytes, SHA-256: `f4f365207c56deb115bceedff3ad8fe98a751c745f9e370cecec6226b8b47184`)
   - **Original Upstream Author / Project**: Ultimate Vocal Remover developers (`Anjok07/ultimatevocalremovergui`, `TRvlvr/model_repo`); MDX-Net architecture by Kuielab / Woosung Choi.
   - **Reference Mirror**: `https://huggingface.co/seanghay/uvr_models` @ `6f4fc0cfb0717c9033ffed12471a53008f145b20`
   - **Conversion Description**: FP32 weights converted to FP16 (`220/220` initializers `FLOAT16`, `+2` I/O `Cast` nodes keeping FP32 I/O). Original conversion tool/version not stamped in ONNX metadata.
   - **Original Model License**: **Unverified** (UVR GUI repository code is MIT-licensed and its README asks third-party developers to honor MIT credit, but `TRvlvr/model_repo` contains no explicit `LICENSE` file).
   - **Redistribution Status**: **BLOCKED / UNRESOLVED** — pending owner licensing decision.

2. **UVR 9703 fp16 (`u9703_16`)**
   - **Converted FP16 File**: `models/UVR_MDXNET_1_9703.fp16.onnx` (`14,871,124` bytes, SHA-256: `21170482d5553916d6e409b46ef5d350fe98c390708f11c33ae6543f39f84e0a`)
   - **Original Upstream FP32 File**: `UVR_MDXNET_1_9703.onnx` (`29,704,436` bytes, SHA-256: `229ad3bb96a037e89d8ed86732d6d3675856e6a07c3e3f02896eac01ec7ee4be`)
   - **Original Upstream Author / Project**: Ultimate Vocal Remover developers (`Anjok07/ultimatevocalremovergui`, `TRvlvr/model_repo`); MDX-Net architecture by Kuielab / Woosung Choi.
   - **Reference Mirror**: `https://huggingface.co/Politrees/UVR_resources` @ `0472e5cd4e0f77b95ca2df7a8162992e6799fa49`
   - **Conversion Description**: FP32 weights converted to FP16 (`220/220` initializers `FLOAT16`, `+2` I/O `Cast` nodes keeping FP32 I/O). Original conversion tool/version not stamped in ONNX metadata.
   - **Original Model License**: **Unverified** (same upstream UVR weight-license gap as `UVR_MDXNET_9482`).
   - **Redistribution Status**: **BLOCKED / UNRESOLVED** — pending owner licensing decision.

3. **Kim Vocal 2 fp16 (`kim16`)**
   - **Converted FP16 Files**: `models/Kim_Vocal_2.fp16.onnx.part1` (`16,777,216` bytes, SHA-256: `8e205e7d67be81b0c8b034705b835bbc125b4fad5521480695e362657a8c4ebe`) + `models/Kim_Vocal_2.fp16.onnx.part2` (`16,621,368` bytes, SHA-256: `db1c7a33432f569ea87a46c36e9412369bbc90611001fc34f7064d15b0b95f1b`); reassembled `33,398,584` bytes, SHA-256: `4751039bb3c9424aab3405f9a4b67571823ed652eba76246c618343c162e82bb`
   - **Original Upstream FP32 File**: `Kim_Vocal_2.onnx` (`66,759,214` bytes, SHA-256: `ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b`)
   - **Original Upstream Author / Project**: Community contributor **KimberleyJSN**, distributed via UVR (`TRvlvr/model_repo`).
   - **Reference Mirror**: `https://huggingface.co/Blane187/all_public_uvr_models` @ `fddec39677560e41e3194f24a9e4c4cd32ef0e83`
   - **Conversion Description**: FP32 weights converted to FP16 (`220/220` initializers `FLOAT16`, `+2` I/O `Cast` nodes keeping FP32 I/O) and split into 2 parts for GitHub file-size limits. Original conversion tool/version not stamped in ONNX metadata.
   - **Original Model License**: **Unverified** (weights carry no standalone license file from KimberleyJSN; third-party mirror `mit` tag does not establish upstream author grant).
   - **Redistribution Status**: **BLOCKED / UNRESOLVED** — pending owner licensing decision.

---

### B. On-Demand Remote Models (Fetched Directly by User Browser — Not Redistributed in This Repo)

| Model ID | Model Name | Upstream Author & Project | Pinned HuggingFace Mirror & Commit SHA | SHA-256 | License & Redistribution Status |
|---|---|---|---|---|---|
| `sp32` | **Spleeter fp32** | Deezer Research (`deezer/spleeter`); ONNX export by `csukuangfj` | `csukuangfj/sherpa-onnx-spleeter-2stems` @ `7001ba316a615cacddb3f9ef3ec416661a277e26` | `vocals.onnx`: `bdc16ab6bf6117ddd4842c19e80e40e2be188fc555295064d424616b0224ac97`<br>`accompaniment.onnx`: `671ace17acd3720674a2bc14de32ac6292453dec20d9eb0ba4255d4ad8e3d8c0` | **CONDITIONAL / AMBIGUOUS** — Spleeter README states *"The code of Spleeter is MIT-licensed"*; pretrained weight license remains open in `deezer/spleeter#898`. |
| `sp16` | **Spleeter fp16** | Deezer Research (`deezer/spleeter`); FP16 ONNX export by `csukuangfj` | `csukuangfj/sherpa-onnx-spleeter-2stems-fp16` @ `93ba771920ade509f8cbd6825b1a90856c797e08` | `vocals.fp16.onnx`: `24cef84aedcd1fe87c0b743ef3370ad34dc1fabf6c9014d6128a75a538c7b668`<br>`accompaniment.fp16.onnx`: `d14cea55793cc531a5875f5f4da08207d1c5ab9292e8e0099a104eecb014fcc0` | **CONDITIONAL / AMBIGUOUS** — Same upstream Spleeter weight ambiguity as `sp32`. |
| `u9482` | **UVR 9482 (FP32)** | Ultimate Vocal Remover (`Anjok07/ultimatevocalremovergui`, `TRvlvr/model_repo`) | `seanghay/uvr_models` @ `6f4fc0cfb0717c9033ffed12471a53008f145b20` | `f4f365207c56deb115bceedff3ad8fe98a751c745f9e370cecec6226b8b47184` | **CONDITIONAL / UNRESOLVED** — Mirror has no license tag; upstream weight license unconfirmed. |
| `kim` | **Kim Vocal 2 (FP32)** | Community contributor **KimberleyJSN** via UVR (`TRvlvr/model_repo`) | `Blane187/all_public_uvr_models` @ `fddec39677560e41e3194f24a9e4c4cd32ef0e83` | `ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b` | **CONDITIONAL / UNRESOLVED** — Mirror lists `mit`, but mirror maintainer is not original weight author. |
