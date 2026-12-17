# FP32-to-FP16 Model Conversion Methodology & Reproducibility

## 1. Forensic Findings on Existing Bundled FP16 Models

Inspection of the ONNX protobuf metadata (`scripts/verify-model-conversion.py`) for all three bundled FP16 models (`UVR_MDXNET_9482.fp16.onnx`, `UVR_MDXNET_1_9703.fp16.onnx`, and reassembled `Kim_Vocal_2.fp16.onnx`) shows:

- **Original conversion script / tool / date**: **Not recorded** inside the ONNX files (`metadata_props` is empty `{}`; `producer_name="pytorch"`, `producer_version="1.9"`, `ir_version=6`, `opset=ai.onnx:13` are inherited verbatim from the upstream FP32 exports). Per audit policy, the original conversion script and timestamp are **not fabricated**.
- **Observed graph changes (FP32 → FP16)**:
  - Node count increased from **178 → 180** (`+2` nodes): two `Cast` nodes (`FLOAT32 → FLOAT16` at graph input, `FLOAT16 → FLOAT32` at graph output), preserving `tensor(float)` I/O (`keep_io_types=True`).
  - Operator set unchanged (`Relu: 66`, `Conv: 40`, `BatchNormalization: 27`, `MatMul: 22`, `Add: 11`, `ConvTranspose: 5`, `Mul: 5`, plus graph plumbing and 2 `Cast` nodes). No custom ops or graph pruning were introduced.
  - All **220 / 220** initializers were converted from `FLOAT32` to `FLOAT16`.
  - Weight elements match `np.float16(FP32)` bit-for-bit on `99.9994%–99.9997%` of all parameters, with the remaining `<0.0006%` differing by at most `1.192093e-07` (consistent with subnormal clamping `min_positive_val=1e-7`, matching `onnxconverter_common.float16.convert_float_to_float16` defaults).

---

## 2. Reproducible Development-Time Conversion Workflow

Conversion utilities are **development-time tools only** and add zero dependencies to the browser application.

### Environment Setup (Isolated Python Virtual Environment)
```bash
python3 -m venv .venv-onnx
source .venv-onnx/bin/activate
pip install --upgrade pip
pip install onnx onnxconverter-common onnxruntime numpy
```

### Convert an Upstream FP32 Model to FP16 (Never Overwrites Source)
```bash
python3 scripts/convert-model-fp32-to-fp16.py \
  --input /path/to/UVR_MDXNET_9482.onnx \
  --output /tmp/UVR_MDXNET_9482.fp16.onnx \
  --metadata-out /tmp/UVR_MDXNET_9482.fp16.meta.json \
  --min-positive-val 1e-7 \
  --max-finite-val 1e4
```

### Verify Structural Integrity, Weight Provenance & Numerical Accuracy
```bash
# Single-file FP16 model
python3 scripts/verify-model-conversion.py \
  --fp16 models/UVR_MDXNET_9482.fp16.onnx \
  --fp32 /path/to/UVR_MDXNET_9482.onnx \
  --run-inference \
  --min-snr-db 25.0

# Split FP16 model (Kim Vocal 2)
python3 scripts/verify-model-conversion.py \
  --fp16 models/Kim_Vocal_2.fp16.onnx.part1 models/Kim_Vocal_2.fp16.onnx.part2 \
  --fp32 /path/to/Kim_Vocal_2.onnx \
  --run-inference \
  --min-snr-db 25.0
```

---

## 3. Reproducibility & Backend Notes

- **Determinism**: Protobuf serialization order and minor subnormal clamping behavior can vary across `onnx` / `onnxconverter-common` versions; therefore, a freshly converted file may have a different SHA-256 from the currently bundled file while remaining numerically equivalent. Always verify numerical tolerance (`--run-inference`, `SNR >= 25 dB`, zero `NaN`/`Inf`, exact output shape) rather than expecting identical file hashes across library versions.
- **CPU vs WebGPU Execution**:
  - `onnxruntime` CPU (`CPUExecutionProvider`) executes FP16 weights cleanly via FP16/FP32 kernels, though FP16 on CPU is not always faster than FP32 (e.g., `UVR_MDXNET_9482` measured `4.20s` FP16 vs `2.87s` FP32 on 4-thread x86 CPU); its primary benefit is halving model download size and weight memory footprint.
  - WebGPU FP16 execution on physical iPhone Safari (Metal) and Android Chrome (Vulkan) is **not tested in CI** and requires manual device verification; Music Remover's `worker.js` preserves automatic fallback to WASM without silently substituting a different model.
- **Licensing Reminder**: Reproducing an FP16 conversion technically does **not** grant permission to redistribute the resulting derivative weights. See [MODEL_PROVENANCE.md](MODEL_PROVENANCE.md) and [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
