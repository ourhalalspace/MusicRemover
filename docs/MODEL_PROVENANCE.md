# Model Provenance & Licensing Audit

This document records the technical provenance, FP32-to-FP16 mapping, numerical validation results, and open-source licensing status for every AI audio separation model configured in **Music Remover** (`models-config.js`, baseline commit `3d401b2`).

## 1. Confirmed Ownership & Provenance Facts

- Original **UVR MDX-Net FP32** models originate from their upstream Ultimate Vocal Remover / community model sources.
- The upstream sources provide the FP32 weights; they do **not** officially publish or endorse the FP16 variants bundled in Music Remover.
- The three bundled FP16 models (`UVR_MDXNET_9482.fp16.onnx`, `UVR_MDXNET_1_9703.fp16.onnx`, `Kim_Vocal_2.fp16.onnx.part1` + `.part2`) are **locally generated reduced-precision derivatives** created by converting the original FP32 model weights from 32-bit float to 16-bit float.
- **No additional model training or fine-tuning** was performed during conversion.
- **License boundaries are kept strictly separate**:
  - Upstream repository source-code license (e.g., MIT on GUI/inference code) does **not** automatically grant weight-redistribution rights.
  - Model-weight license, training-dataset rights, conversion-tool license, and ONNX Runtime license are evaluated independently.

---

## 2. Complete Model Inventory & FP32-to-FP16 Mapping

### A. UVR / MDX-Net Models (3 FP32/FP16 Pairs — 5 Configured Entries)

| Model ID | Filename | Role & Distribution | Architecture & I/O (`tensor(float)`) | Exact Bytes | SHA-256 | Upstream Source / Commit |
|---|---|---|---|---:|---|---|
| `u9482` | `UVR_MDXNET_9482.onnx` | Upstream FP32 (on-demand) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 2048, 256]`, `n_fft=6144`, 178 nodes, 220 `FLOAT32` inits | `29,704,436` | `f4f365207c56deb115bceedff3ad8fe98a751c745f9e370cecec6226b8b47184` | UVR (`Anjok07/ultimatevocalremovergui` / `TRvlvr/model_repo`), mirrored at `seanghay/uvr_models` @ `6f4fc0cfb0717c9033ffed12471a53008f145b20` |
| `u9482_16` | `models/UVR_MDXNET_9482.fp16.onnx` | **Locally converted FP16 derivative** (bundled) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 2048, 256]`, 180 nodes (+2 I/O `Cast`), 220 `FLOAT16` inits | `14,871,124` | `9589279000cfd99067dfe5e66057156f64201899306d89d866c9538735d50be0` | Converted from `UVR_MDXNET_9482.onnx` (`f4f36520…`) |
| *(source only)* | `UVR_MDXNET_1_9703.onnx` | Upstream FP32 reference (not configured in UI) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 2048, 256]`, `n_fft=6144`, 178 nodes, 220 `FLOAT32` inits | `29,704,436` | `229ad3bb96a037e89d8ed86732d6d3675856e6a07c3e3f02896eac01ec7ee4be` | UVR (`Anjok07/ultimatevocalremovergui` / `TRvlvr/model_repo`), mirrored at `Politrees/UVR_resources` @ `0472e5cd4e0f77b95ca2df7a8162992e6799fa49` |
| `u9703_16` | `models/UVR_MDXNET_1_9703.fp16.onnx` | **Locally converted FP16 derivative** (bundled) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 2048, 256]`, 180 nodes (+2 I/O `Cast`), 220 `FLOAT16` inits | `14,871,124` | `21170482d5553916d6e409b46ef5d350fe98c390708f11c33ae6543f39f84e0a` | Converted from `UVR_MDXNET_1_9703.onnx` (`229ad3bb…`) |
| `kim` | `Kim_Vocal_2.onnx` | Upstream FP32 (on-demand) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 3072, 256]`, `n_fft=7680`, 178 nodes, 220 `FLOAT32` inits | `66,759,214` | `ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b` | Community UVR author **KimberleyJSN** (`TRvlvr/model_repo`), mirrored at `Blane187/all_public_uvr_models` @ `fddec39677560e41e3194f24a9e4c4cd32ef0e83` |
| `kim16` | `models/Kim_Vocal_2.fp16.onnx.part1` + `.part2` | **Locally converted FP16 derivative** (bundled, split into 2 parts) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 3072, 256]`, 180 nodes (+2 I/O `Cast`), 220 `FLOAT16` inits | `33,398,584` (`16,777,216` + `16,621,368`) | Combined: `4751039bb3c9424aab3405f9a4b67571823ed652eba76246c618343c162e82bb` (part1: `8e205e7d67be81b0c8b034705b835bbc125b4fad5521480695e362657a8c4ebe`, part2: `db1c7a33432f569ea87a46c36e9412369bbc90611001fc34f7064d15b0b95f1b`) | Converted from `Kim_Vocal_2.onnx` (`ce74ef3b…`) |

### B. Spleeter Models (On-Demand Third-Party ONNX Exports — 2 Configured Entries)

| Model ID | Files | Distribution | Exact Bytes | SHA-256 | Upstream Source / Mirror Commit |
|---|---|---|---|---:|---|
| `sp32` | `vocals.onnx`, `accompaniment.onnx` | On-demand (default) | `39,318,336` + `39,318,343` | `vocals`: `bdc16ab6bf6117ddd4842c19e80e40e2be188fc555295064d424616b0224ac97`<br>`accompaniment`: `671ace17acd3720674a2bc14de32ac6292453dec20d9eb0ba4255d4ad8e3d8c0` | Deezer Spleeter 2-stems; ONNX export by `csukuangfj/sherpa-onnx-spleeter-2stems` @ `7001ba316a615cacddb3f9ef3ec416661a277e26` |
| `sp16` | `vocals.fp16.onnx`, `accompaniment.fp16.onnx` | On-demand | `19,681,017` + `19,681,024` | `vocals`: `24cef84aedcd1fe87c0b743ef3370ad34dc1fabf6c9014d6128a75a538c7b668`<br>`accompaniment`: `d14cea55793cc531a5875f5f4da08207d1c5ab9292e8e0099a104eecb014fcc0` | Deezer Spleeter 2-stems FP16; ONNX export by `csukuangfj/sherpa-onnx-spleeter-2stems-fp16` @ `93ba771920ade509f8cbd6825b1a90856c797e08` |

---

## 3. Forensic Weight-Level & Numerical Validation (Phase C)

Executed with `scripts/verify-model-conversion.py` using `onnxruntime 1.32.0` (`CPUExecutionProvider`) on identical deterministic synthetic stereo harmonic+noise spectrogram inputs (`float32`, seed `42`).

| Pair | Weight Bit-Exact vs `np.float16(FP32)` | Max Weight Cast Diff | Output Shape & NaN/Inf | Vocal Max Abs Err | Vocal RMSE | Vocal Rel L2 | Vocal SNR (dB) | Pearson Corr | Instrumental Residual SNR (dB) |
|---|---|---:|---|---:|---:|---:|---:|---:|---:|
| `UVR_MDXNET_9482` | `7,420,524 / 7,420,548` (`99.999677%`) | `1.192093e-07` | `(1,4,2048,256)` FP32, `NaN=False, Inf=False` | `8.077e-02` | `7.404e-03` | `2.608e-02` | **31.67 dB** | `0.999665` | **31.76 dB** |
| `UVR_MDXNET_1_9703` | `7,420,514 / 7,420,548` (`99.999542%`) | `1.192093e-07` | `(1,4,2048,256)` FP32, `NaN=False, Inf=False` | `3.927e-02` | `3.717e-03` | `1.029e-02` | **39.76 dB** | `0.999941` | **39.81 dB** |
| `Kim_Vocal_2` | `16,684,129 / 16,684,228` (`99.999407%`) | `1.192093e-07` | `(1,4,3072,256)` FP32, `NaN=False, Inf=False` | `1.242e-01` | `4.805e-03` | `1.467e-02` | **36.67 dB** | `0.999853` | **36.73 dB** |

- **Technical Proof**: All three bundled FP16 models match `220/220` initializer names/shapes and `>99.9994%` of weight elements bit-for-bit against IEEE-754 `float16(FP32)`. The tiny `~0.0004%` tail differs by at most `1.192093e-07` (`2^-23`), consistent with subnormal clamping (`min_positive_val=1e-7`) during standard FP16 conversion.
- **Untested Backends (`NOT TESTED`)**: Browser WebGPU (iPhone Safari Metal, Android Chrome Vulkan, desktop WebGPU) and browser WASM FP16 inference were **not** executed in this Node/Python validation pass.

---

## 4. Licensing & Redistribution Classification

> **Important**: Technical integrity and provenance are established above, **not** legal redistribution rights. A model is never classified `VERIFIED` merely because it loads or passes numerical validation.

| Model ID | Technical Provenance | Redistribution Rights Evidence | Final Classification | Reason & Required Owner Action |
|---|---|---|---|---|
| `u9482_16` | Verified against `UVR_MDXNET_9482.onnx` | **Unresolved** — `Anjok07/ultimatevocalremovergui` README requests MIT credit for UVR models, but `TRvlvr/model_repo` has no `LICENSE` file and commercial/redistribution queries remain unanswered (UVR Discussions #2307, Issues #2185/#2341). | **BLOCKED** | Bundled directly in `models/`. Do not claim verified redistribution rights until upstream confirmation is obtained or bundled weights are removed from Git. |
| `u9703_16` | Verified against `UVR_MDXNET_1_9703.onnx` | **Unresolved** — Same upstream UVR weight-license gap as `u9482_16`. | **BLOCKED** | Bundled directly in `models/`. Same owner decision required as `u9482_16`. |
| `kim16` | Verified against `Kim_Vocal_2.onnx` | **Unresolved** — Trained by community contributor **KimberleyJSN**; upstream UVR MIT code/README wording does not conclusively grant derivative redistribution rights for community weights (UVR Issues #2185, #2341). | **BLOCKED** | Bundled directly in `models/` (split `.part1`/`.part2`). Highest legal risk among bundled files; requires explicit owner decision. |
| `u9482` | Upstream FP32 SHA-256 verified | **Unresolved** — Fetched directly by user browser from third-party HuggingFace mirror `seanghay/uvr_models` (no HF license tag); mirror maintainer is not original author. | **CONDITIONAL** | Not redistributed inside this repo, but downstream mirror availability & upstream weight terms remain unconfirmed. |
| `kim` | Upstream FP32 SHA-256 verified | **Unresolved** — Fetched directly by user browser from third-party HuggingFace mirror `Blane187/all_public_uvr_models`; mirror's `mit` tag cannot independently override original author rights. | **CONDITIONAL** | Not redistributed inside this repo, but mirror license tag must not be misrepresented as author-confirmed MIT. |
| `sp32` | SHA-256 pinned in `models-config.js` | **Ambiguous** — `deezer/spleeter` README states *"The code of Spleeter is MIT-licensed"*; pretrained weight licensing remains open in `deezer/spleeter#898`. | **CONDITIONAL** | Not redistributed inside this repo; document upstream ambiguity transparently. |
| `sp16` | SHA-256 pinned in `models-config.js` | **Ambiguous** — Same upstream Spleeter weight ambiguity as `sp32`; FP16 ONNX export by `csukuangfj`. | **CONDITIONAL** | Not redistributed inside this repo; document upstream ambiguity transparently. |
