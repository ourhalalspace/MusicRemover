# Model Provenance & Licensing Audit

This document records the technical provenance, FP32-to-FP16 mapping, numerical validation results, and second-pass open-source licensing evidence review for every AI audio separation model configured in **Music Remover** (`models-config.js`, baseline commit `3d401b2`).

## 1. Confirmed Ownership & Provenance Facts

- Original **UVR MDX-Net FP32** models originate from their upstream Ultimate Vocal Remover / community model sources.
- The upstream sources provide the FP32 weights; they do **not** officially publish or endorse the FP16 variants bundled in Music Remover.
- The three bundled FP16 models (`UVR_MDXNET_9482.fp16.onnx`, `UVR_MDXNET_1_9703.fp16.onnx`, `Kim_Vocal_2.fp16.onnx.part1` + `.part2`) are **locally generated reduced-precision derivatives** created by converting the original FP32 model weights from 32-bit float to 16-bit float.
- **No additional model training or fine-tuning** was performed during conversion.
- **License layers are evaluated independently**:
  1. Original author licensing evidence.
  2. Repository uploader licensing claims.
  3. Third-party mirror licensing claims.
  4. Technical provenance and file hash matching.
  5. Rights to create and redistribute converted FP16 derivatives.

---

## 2. Complete Model Inventory & FP32-to-FP16 Mapping

### A. UVR / MDX-Net Models (3 FP32/FP16 Pairs — 5 Configured Entries)

| Model ID | Filename | Role & Distribution | Architecture & I/O (`tensor(float)`) | Exact Bytes | SHA-256 | Upstream Source / Mirror Commit |
|---|---|---|---|---:|---|---|
| `u9482` | `UVR_MDXNET_9482.onnx` | Upstream FP32 (on-demand) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 2048, 256]`, `n_fft=6144`, 178 nodes, 220 `FLOAT32` inits | `29,704,436` | `f4f365207c56deb115bceedff3ad8fe98a751c745f9e370cecec6226b8b47184` | UVR (`Anjok07/ultimatevocalremovergui` / `TRvlvr/model_repo`), mirrored at `seanghay/uvr_models` @ `6f4fc0cfb0717c9033ffed12471a53008f145b20` |
| `u9482_16` | `models/UVR_MDXNET_9482.fp16.onnx` | **Locally converted FP16 derivative** (bundled) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 2048, 256]`, 180 nodes (+2 I/O `Cast`), 220 `FLOAT16` inits | `14,871,124` | `9589279000cfd99067dfe5e66057156f64201899306d89d866c9538735d50be0` | Converted from `UVR_MDXNET_9482.onnx` (`f4f36520…`) |
| *(source only)* | `UVR_MDXNET_1_9703.onnx` | Upstream FP32 reference (not configured in UI) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 2048, 256]`, `n_fft=6144`, 178 nodes, 220 `FLOAT32` inits | `29,704,436` | `229ad3bb96a037e89d8ed86732d6d3675856e6a07c3e3f02896eac01ec7ee4be` | UVR (`Anjok07/ultimatevocalremovergui` / `TRvlvr/model_repo`), mirrored at `Politrees/UVR_resources` @ `0472e5cd4e0f77b95ca2df7a8162992e6799fa49` |
| `u9703_16` | `models/UVR_MDXNET_1_9703.fp16.onnx` | **Locally converted FP16 derivative** (bundled) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 2048, 256]`, 180 nodes (+2 I/O `Cast`), 220 `FLOAT16` inits | `14,871,124` | `21170482d5553916d6e409b46ef5d350fe98c390708f11c33ae6543f39f84e0a` | Converted from `UVR_MDXNET_1_9703.onnx` (`229ad3bb…`) |
| `kim` | `Kim_Vocal_2.onnx` | Upstream FP32 (on-demand) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 3072, 256]`, `n_fft=7680`, 178 nodes, 220 `FLOAT32` inits | `66,759,214` | `ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b` | Community UVR contributor **KimberleyJSN** (`TRvlvr/model_repo`), mirrored at `Blane187/all_public_uvr_models` @ `fddec39677560e41e3194f24a9e4c4cd32ef0e83` |
| `kim16` | `models/Kim_Vocal_2.fp16.onnx.part1` + `.part2` | **Locally converted FP16 derivative** (bundled, split into 2 parts) | MDX-Net TFC-TDF-U-Net v2, `[batch, 4, 3072, 256]`, 180 nodes (+2 I/O `Cast`), 220 `FLOAT16` inits | `33,398,584` (`16,777,216` + `16,621,368`) | Combined: `4751039bb3c9424aab3405f9a4b67571823ed652eba76246c618343c162e82bb` (part1: `8e205e7d67be81b0c8b034705b835bbc125b4fad5521480695e362657a8c4ebe`, part2: `db1c7a33432f569ea87a46c36e9412369bbc90611001fc34f7064d15b0b95f1b`) | Converted from `Kim_Vocal_2.onnx` (`ce74ef3b…`) |

### B. Spleeter Models (On-Demand Third-Party ONNX Exports — 2 Configured Entries)

| Model ID | Files | Distribution | Exact Bytes | SHA-256 | Upstream Source / Mirror Commit |
|---|---|---|---|---:|---|
| `sp32` | `vocals.onnx`, `accompaniment.onnx` | On-demand (default) | `39,318,336` + `39,318,343` | `vocals`: `bdc16ab6bf6117ddd4842c19e80e40e2be188fc555295064d424616b0224ac97`<br>`accompaniment`: `671ace17acd3720674a2bc14de32ac6292453dec20d9eb0ba4255d4ad8e3d8c0` | Deezer Research (`deezer/spleeter`); ONNX export by `csukuangfj/sherpa-onnx-spleeter-2stems` @ `7001ba316a615cacddb3f9ef3ec416661a277e26` |
| `sp16` | `vocals.fp16.onnx`, `accompaniment.fp16.onnx` | On-demand | `19,681,017` + `19,681,024` | `vocals`: `24cef84aedcd1fe87c0b743ef3370ad34dc1fabf6c9014d6128a75a538c7b668`<br>`accompaniment`: `d14cea55793cc531a5875f5f4da08207d1c5ab9292e8e0099a104eecb014fcc0` | Deezer Research (`deezer/spleeter`); FP16 ONNX export by `csukuangfj/sherpa-onnx-spleeter-2stems-fp16` @ `93ba771920ade509f8cbd6825b1a90856c797e08` |

---

## 3. Forensic Weight-Level & Numerical Validation (Phase C)

Executed with `scripts/verify-model-conversion.py` using `onnxruntime 1.32.0` (`CPUExecutionProvider`, 4 threads) on identical deterministic synthetic stereo harmonic+noise spectrogram inputs (`float32`, seed `42`).

| Pair | Weight Bit-Exact vs `np.float16(FP32)` | Max Weight Cast Diff | Output Shape & NaN/Inf | Vocal Max Abs Err | Vocal RMSE | Vocal Rel L2 | Vocal SNR (dB) | Pearson Corr | Instrumental Residual SNR (dB) |
|---|---|---:|---|---:|---:|---:|---:|---:|---:|
| `UVR_MDXNET_9482` | `7,420,524 / 7,420,548` (`99.999677%`) | `1.192093e-07` | `(1,4,2048,256)` FP32, `NaN=False, Inf=False` | `8.077e-02` | `7.404e-03` | `2.608e-02` | **31.67 dB** | `0.999665` | **31.76 dB** |
| `UVR_MDXNET_1_9703` | `7,420,514 / 7,420,548` (`99.999542%`) | `1.192093e-07` | `(1,4,2048,256)` FP32, `NaN=False, Inf=False` | `3.927e-02` | `3.717e-03` | `1.029e-02` | **39.76 dB** | `0.999941` | **39.81 dB** |
| `Kim_Vocal_2` | `16,684,129 / 16,684,228` (`99.999407%`) | `1.192093e-07` | `(1,4,3072,256)` FP32, `NaN=False, Inf=False` | `1.242e-01` | `4.805e-03` | `1.467e-02` | **36.67 dB** | `0.999853` | **36.73 dB** |

- **Untested Backends (`NOT TESTED`)**: Browser WebGPU FP16 (iPhone Safari Metal, Android Chrome Vulkan, desktop WebGPU) and browser WASM FP16 were not executed in this Python/Node pass.

---

## 4. Second-Pass Primary-Source Licensing Evidence Review

### A. Official UVR Upstream Statements (`Anjok07/ultimatevocalremovergui`)
1. `https://github.com/Anjok07/ultimatevocalremovergui/blob/master/README.md` contains both:
   - Scope boundary: *"The MIT license covers the UVR code only. It does not cover the libraries, programs, fonts, networks or models that UVR brings together. Each of those keeps its own license, set by its own authors."*
   - Community models clause: *"The models in the Download Center come from many people across the community. Please check each model's license before using it in your own work, and credit its authors."*
   - UVR-models permission clause: *"For all third-party application developers who wish to use UVR's code or models, please honor the MIT license by providing credit to UVR and its developers."*
2. `https://github.com/Anjok07/ultimatevocalremovergui/blob/master/THIRD_PARTY_NOTICES.md` reiterates: *"Models are not part of UVR. Each model you download belongs to its authors, and its license is shown in the Download Center."*
3. `https://github.com/TRvlvr/model_repo` (official UVR model download host, contributors `TRvlvr` and `Anjok07`) has **no standalone `LICENSE` file**, and community licensing clarification threads (`Anjok07/ultimatevocalremovergui` Issues `#2185`, `#2341`, Discussion `#2307`) remain unanswered.

### B. Hugging Face Mirrors Distributing Exact Model Hashes
| Hugging Face Mirror | Exact File & SHA-256 Verified | HF Frontmatter License Tag | Full License Text? | Author Attribution & Provenance? | Assessment |
|---|---|---|---|---|---|
| `Politrees/UVR_resources` (`main` / `0472e5cd`) | `UVR_MDXNET_1_9703.onnx` (`229ad3bb…`) | `license: mit` | **No** (292-byte README) | **No** (links only to `Politrees/UVR_resources` GitHub) | Third-party mirror badge only; cannot independently establish upstream rights. |
| `Blane187/all_public_uvr_models` (`fddec396`) | `Kim_Vocal_2.onnx` (`ce74ef3b…`) | `license: mit` | **No** (515-byte README) | **Partial** (links to `Anjok07/ultimatevocalremovergui`, no KimberleyJSN attribution) | Third-party mirror badge only; does not establish KimberleyJSN derivative redistribution permission. |
| `seanghay/uvr_models` (`6f4fc0cf`) | `UVR_MDXNET_9482.onnx` (`f4f36520…`) | **None** (no `README.md` at pinned commit) | **No** | **No** | Unlicensed mirror snapshot; relies on upstream UVR evidence. |
| `csukuangfj/sherpa-onnx-spleeter-2stems` (`7001ba31`) & `-fp16` (`93ba7719`) | `vocals*.onnx`, `accompaniment*.onnx` | **None** (no `README.md` at pinned commits) | **No** | **No** | Third-party ONNX export mirror; relies on upstream Deezer Spleeter evidence. |

### C. Official Spleeter JOSS Paper vs. Current `deezer/spleeter` README
- **Primary Author Publication**: Hennequin, R., Khlif, A., Voituret, F., & Moussallam, M. (2020), *Spleeter: a fast and efficient music source separation tool with pre-trained models*, *Journal of Open Source Software*, 5(50), 2154 (`https://www.theoj.org/joss-papers/joss.02154/10.21105.joss.02154.pdf` and `https://github.com/deezer/spleeter/blob/master/paper.md`) explicitly states verbatim:
  > *"Spleeter source code and pre-trained models are available on github and distributed under a MIT license."*
- **Current Repository README**: `https://github.com/deezer/spleeter` currently uses narrower wording (*"The code of Spleeter is MIT-licensed."*) and `https://github.com/deezer/spleeter/issues/898` remains open without a maintainer reply reconciling the README with the JOSS paper.
- **Assessment**: The JOSS 2020 paper provides strong original-author evidence that the pretrained weights were released under MIT, while the narrower README wording and unlabeled `csukuangfj` ONNX mirror keep the status `CONDITIONAL` rather than unconditionally `VERIFIED`.

### D. Retaining Upstream License & Attribution on FP16 Derivatives
- Where an upstream model is legitimately covered by **MIT** (as indicated by UVR's README clause for UVR-authored models, or by the Spleeter JOSS paper), MIT permits creating and redistributing derivative works — including FP32→FP16 precision conversions — **provided** the upstream copyright/attribution notice and MIT permission notice are preserved, and the derivative is clearly labeled as a locally converted variant not endorsed by upstream.
- Where the original weight author has **not** published an MIT or permissive redistribution grant (e.g., community-authored `Kim_Vocal_2` by KimberleyJSN, where UVR explicitly disclaims license coverage), locally converting FP32→FP16 **cannot** grant redistribution rights; bundling `kim16` in Git remains `BLOCKED` pending direct author confirmation or owner removal.

---

## 5. Revised Per-Model Classification Matrix

| Model ID | Original Author Evidence | Uploader / Mirror Claim | Technical Provenance | Derivative Redistribution Right | Classification |
|---|---|---|---|---|---|
| `u9482` (on-demand FP32) | UVR README MIT-credit clause for UVR models; `TRvlvr/model_repo` has no `LICENSE`; `#2307` unanswered | `seanghay/uvr_models` has no README/license tag | SHA-256 `f4f36520…` verified | Not redistributed in repo (user browser fetch) | **CONDITIONAL** |
| `u9482_16` (bundled FP16) | UVR README explicitly asks developers using *"UVR's code or models"* to honor MIT with credit; however README also limits `LICENSE` to code and `#2307` is unanswered | Music Remover local FP16 derivative (not upstream) | Verified `99.9997%` bit-exact to `u9482`, `31.67 dB` SNR | **Conditional**: MIT permits FP16 derivatives with attribution if UVR's README model clause governs, but lacks formal `LICENSE` on `TRvlvr/model_repo` | **CONDITIONAL** |
| `u9703_16` (bundled FP16) | Same UVR-team README MIT-credit clause & `TRvlvr/model_repo` gap as `u9482_16` | `Politrees/UVR_resources` tags `mit` (no text/provenance); Music Remover local FP16 derivative | Verified `99.9995%` bit-exact to `UVR_MDXNET_1_9703.onnx`, `39.76 dB` SNR | **Conditional**: Same basis and caveat as `u9482_16` | **CONDITIONAL** |
| `kim` (on-demand FP32) | Community-trained by **KimberleyJSN**; UVR README/notices explicitly exclude community models from UVR's MIT license | `Blane187/all_public_uvr_models` tags `mit` (no license text, no KimberleyJSN grant) | SHA-256 `ce74ef3b…` verified | Not redistributed in repo (user browser fetch), but upstream author license unverified | **CONDITIONAL** |
| `kim16` (bundled FP16) | Community-trained by **KimberleyJSN**; UVR explicitly disclaims license coverage; no direct KimberleyJSN redistribution license found | `Blane187` mirror `mit` tag is not an author grant; Music Remover local FP16 derivative | Verified `99.9994%` bit-exact to `kim`, `36.67 dB` SNR | **Unverified for bundled redistribution** — requires KimberleyJSN confirmation or removal from Git | **BLOCKED** |
| `sp32` (on-demand FP32) | Strong: Hennequin et al. (2020) JOSS paper explicitly states *"source code and pre-trained models ... distributed under a MIT license"*; current README narrower (`#898` open) | `csukuangfj/sherpa-onnx-spleeter-2stems` has no README/license tag | SHA-256 pinned in `models-config.js` | Not redistributed in repo (user browser fetch); MIT attribution retained | **CONDITIONAL** |
| `sp16` (on-demand FP16) | Same Deezer Spleeter JOSS 2020 vs. README evidence as `sp32` | `csukuangfj/sherpa-onnx-spleeter-2stems-fp16` has no README/license tag | SHA-256 pinned in `models-config.js` | Not redistributed in repo (user browser fetch); third-party FP16 ONNX export | **CONDITIONAL** |
