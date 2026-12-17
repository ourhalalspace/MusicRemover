#!/usr/bin/env python3
"""
Development-time ONNX model provenance and FP32-vs-FP16 numerical verification utility.

Uses only Python stdlib protobuf wire decoding for structural/weight inspection,
and optionally numpy + onnxruntime for controlled synthetic-input inference validation.
Never modifies any model file.
"""

import argparse
import hashlib
import json
import os
import sys
import tempfile
import time
from collections import Counter

DTYPE_NAMES = {
    1: "FLOAT32",
    2: "UINT8",
    3: "INT8",
    4: "UINT16",
    5: "INT16",
    6: "INT32",
    7: "INT64",
    8: "STRING",
    9: "BOOL",
    10: "FLOAT16",
    11: "DOUBLE",
    12: "UINT32",
    13: "UINT64",
    16: "BFLOAT16",
}


def read_varint(buf: bytes, pos: int):
    res, shift = 0, 0
    while True:
        b = buf[pos]
        pos += 1
        res |= (b & 0x7F) << shift
        if not (b & 0x80):
            return res, pos
        shift += 7


def iter_fields(buf: bytes, start: int = 0, end: int = None):
    if end is None:
        end = len(buf)
    pos = start
    while pos < end:
        tag, pos = read_varint(buf, pos)
        field_num, wire = tag >> 3, tag & 7
        if wire == 0:
            val, pos = read_varint(buf, pos)
            yield field_num, wire, val
        elif wire == 1:
            yield field_num, wire, buf[pos : pos + 8]
            pos += 8
        elif wire == 2:
            ln, pos = read_varint(buf, pos)
            yield field_num, wire, (pos, pos + ln)
            pos += ln
        elif wire == 5:
            yield field_num, wire, buf[pos : pos + 4]
            pos += 4
        else:
            break


def load_bytes(paths):
    chunks = []
    for p in paths:
        with open(p, "rb") as f:
            chunks.append(f.read())
    return b"".join(chunks)


def parse_onnx_bytes(data: bytes, extract_weights: bool = False):
    meta = {
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "ir_version": None,
        "producer_name": "",
        "producer_version": "",
        "opsets": [],
        "metadata_props": {},
    }
    op_counts = Counter()
    init_dtypes = Counter()
    init_bytes = Counter()
    node_count = 0
    weights = {}

    for fn, w, v in iter_fields(data):
        if fn == 1 and w == 0:
            meta["ir_version"] = v
        elif fn == 2 and w == 2:
            meta["producer_name"] = data[v[0] : v[1]].decode("utf-8", "replace")
        elif fn == 3 and w == 2:
            meta["producer_version"] = data[v[0] : v[1]].decode("utf-8", "replace")
        elif fn == 8 and w == 2:
            dom, ver = "", None
            for sfn, sw, sv in iter_fields(data, v[0], v[1]):
                if sfn == 1 and sw == 2:
                    dom = data[sv[0] : sv[1]].decode("utf-8", "replace")
                elif sfn == 2 and sw == 0:
                    ver = sv
            meta["opsets"].append([dom or "ai.onnx", ver])
        elif fn == 14 and w == 2:
            k, val = "", ""
            for sfn, sw, sv in iter_fields(data, v[0], v[1]):
                if sfn == 1 and sw == 2:
                    k = data[sv[0] : sv[1]].decode("utf-8", "replace")
                elif sfn == 2 and sw == 2:
                    val = data[sv[0] : sv[1]].decode("utf-8", "replace")
            meta["metadata_props"][k] = val
        elif fn == 7 and w == 2:
            for gfn, gw, gv in iter_fields(data, v[0], v[1]):
                if gfn == 1 and gw == 2:
                    node_count += 1
                    for nfn, nw, nv in iter_fields(data, gv[0], gv[1]):
                        if nfn == 4 and nw == 2:
                            op_counts[data[nv[0] : nv[1]].decode("utf-8", "replace")] += 1
                elif gfn == 5 and gw == 2:
                    name, dt, raw, flts = "", 0, None, []
                    for tfn, tw, tv in iter_fields(data, gv[0], gv[1]):
                        if tfn == 2 and tw == 0:
                            dt = tv
                        elif tfn == 8 and tw == 2:
                            name = data[tv[0] : tv[1]].decode("utf-8", "replace")
                        elif tfn == 9 and tw == 2:
                            raw = data[tv[0] : tv[1]]
                        elif tfn == 4 and tw == 2 and extract_weights:
                            import numpy as _np
                            flts.append(_np.frombuffer(data[tv[0] : tv[1]], dtype=_np.float32))
                    dt_name = DTYPE_NAMES.get(dt, f"TYPE_{dt}")
                    init_dtypes[dt_name] += 1
                    init_bytes[dt_name] += gv[1] - gv[0]
                    if extract_weights:
                        import numpy as _np
                        if dt == 1:
                            arr = _np.frombuffer(raw, dtype=_np.float32) if raw is not None else (_np.concatenate(flts) if flts else _np.array([], dtype=_np.float32))
                        elif dt == 10:
                            arr = _np.frombuffer(raw, dtype=_np.float16) if raw is not None else _np.array([], dtype=_np.float16)
                        else:
                            arr = None
                        weights[name] = (dt_name, arr)

    meta["node_count"] = node_count
    meta["cast_nodes"] = op_counts.get("Cast", 0)
    meta["initializer_dtypes"] = dict(init_dtypes)
    meta["initializer_bytes"] = dict(init_bytes)
    return meta, weights


def compare_weights(w32, w16):
    import numpy as np
    common = sorted(set(w32) & set(w16))
    exact_tensors = 0
    total_elems = 0
    exact_elems = 0
    max_diff = 0.0
    for k in common:
        _, a32 = w32[k]
        _, a16 = w16[k]
        if a32 is not None and a16 is not None and a32.size == a16.size:
            c32 = a32.astype(np.float16)
            if np.array_equal(c32.view(np.uint16), a16.view(np.uint16)):
                exact_tensors += 1
            total_elems += int(a32.size)
            exact_elems += int(np.sum(c32.view(np.uint16) == a16.view(np.uint16)))
            if a32.size:
                md = float(np.max(np.abs(c32.astype(np.float32) - a16.astype(np.float32))))
                if md > max_diff:
                    max_diff = md
    return {
        "common_tensors": len(common),
        "exact_tensors": exact_tensors,
        "total_elements": total_elems,
        "exact_elements": exact_elems,
        "exact_element_pct": round(100.0 * exact_elems / max(1, total_elems), 6),
        "max_cast_diff": max_diff,
    }


def run_synthetic_inference(fp32_path, fp16_bytes):
    import numpy as np
    import onnxruntime as ort

    tmp_fp16 = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".onnx", delete=False) as tf:
            tf.write(fp16_bytes)
            tmp_fp16 = tf.name

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 4
        s32 = ort.InferenceSession(fp32_path, sess_options=opts, providers=["CPUExecutionProvider"])
        s16 = ort.InferenceSession(tmp_fp16, sess_options=opts, providers=["CPUExecutionProvider"])

        inp = s32.get_inputs()[0]
        shape = [1 if isinstance(d, str) or d is None else int(d) for d in inp.shape]
        dim_f = shape[2] if len(shape) == 4 else 2048
        dim_t = shape[3] if len(shape) == 4 else 256

        rng = np.random.default_rng(42)
        x = np.zeros(shape, dtype=np.float32)
        if len(shape) == 4 and shape[1] == 4:
            freqs = np.linspace(0, 1, dim_f, dtype=np.float32)[:, None]
            times = np.linspace(0, 2 * np.pi, dim_t, dtype=np.float32)[None, :]
            x[0, 0] = 0.25 * np.exp(-((freqs - 0.08) / 0.04) ** 2) * np.cos(3 * times) + 0.02 * rng.standard_normal((dim_f, dim_t))
            x[0, 1] = 0.25 * np.exp(-((freqs - 0.08) / 0.04) ** 2) * np.sin(3 * times) + 0.02 * rng.standard_normal((dim_f, dim_t))
            x[0, 2] = 0.22 * np.exp(-((freqs - 0.08) / 0.04) ** 2) * np.cos(3 * times + 0.2) + 0.02 * rng.standard_normal((dim_f, dim_t))
            x[0, 3] = 0.22 * np.exp(-((freqs - 0.08) / 0.04) ** 2) * np.sin(3 * times + 0.2) + 0.02 * rng.standard_normal((dim_f, dim_t))
        else:
            x = (0.05 * rng.standard_normal(shape)).astype(np.float32)

        t0 = time.time()
        y32 = s32.run(None, {s32.get_inputs()[0].name: x})[0]
        t32 = time.time() - t0

        t1 = time.time()
        y16 = s16.run(None, {s16.get_inputs()[0].name: x})[0]
        t16 = time.time() - t1

        diff = np.abs(y32 - y16)
        l2_32 = float(np.linalg.norm(y32))
        l2_diff = float(np.linalg.norm(y32 - y16))
        inst32 = x - y32
        inst16 = x - y16

        return {
            "onnxruntime_version": ort.__version__,
            "provider": "CPUExecutionProvider",
            "input_shape": shape,
            "fp32_output_shape": list(y32.shape),
            "fp16_output_shape": list(y16.shape),
            "fp32_has_nan_or_inf": bool(np.isnan(y32).any() or np.isinf(y32).any()),
            "fp16_has_nan_or_inf": bool(np.isnan(y16).any() or np.isinf(y16).any()),
            "vocal_max_abs_err": float(np.max(diff)),
            "vocal_mean_abs_err": float(np.mean(diff)),
            "vocal_rmse": float(np.sqrt(np.mean((y32 - y16) ** 2))),
            "vocal_rel_l2_err": l2_diff / (l2_32 + 1e-12),
            "vocal_snr_db": round(20.0 * float(np.log10((l2_32 + 1e-12) / (l2_diff + 1e-12))), 3),
            "vocal_pearson_corr": round(float(np.corrcoef(y32.ravel(), y16.ravel())[0, 1]), 8),
            "instrumental_snr_db": round(
                20.0 * float(np.log10((float(np.linalg.norm(inst32)) + 1e-12) / (float(np.linalg.norm(inst32 - inst16)) + 1e-12))),
                3,
            ),
            "fp32_cpu_seconds": round(t32, 3),
            "fp16_cpu_seconds": round(t16, 3),
        }
    finally:
        if tmp_fp16 and os.path.exists(tmp_fp16):
            os.unlink(tmp_fp16)


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify ONNX FP16 model structure, weight provenance, and numerical accuracy.")
    parser.add_argument("--fp16", nargs="+", required=True, help="Path(s) to FP16 .onnx file (or ordered .part1 .part2 files)")
    parser.add_argument("--fp32", help="Optional path to upstream FP32 .onnx file for weight and numerical comparison")
    parser.add_argument("--run-inference", action="store_true", help="Run controlled synthetic-input FP32 vs FP16 inference")
    parser.add_argument("--min-snr-db", type=float, default=25.0, help="Minimum acceptable vocal SNR (dB) for pass (default: 25.0)")
    args = parser.parse_args()

    fp16_bytes = load_bytes(args.fp16)
    extract_w = bool(args.fp32)
    fp16_meta, w16 = parse_onnx_bytes(fp16_bytes, extract_weights=extract_w)

    report = {"fp16": fp16_meta}
    ok = True

    if fp16_meta["initializer_dtypes"].get("FLOAT16", 0) == 0:
        report["error"] = "FP16 model contains zero FLOAT16 initializers."
        ok = False

    if args.fp32:
        fp32_bytes = load_bytes([args.fp32])
        fp32_meta, w32 = parse_onnx_bytes(fp32_bytes, extract_weights=True)
        report["fp32"] = fp32_meta
        report["weight_provenance"] = compare_weights(w32, w16)
        if report["weight_provenance"]["exact_element_pct"] < 99.9:
            ok = False

        if args.run_inference:
            inf = run_synthetic_inference(args.fp32, fp16_bytes)
            report["numerical_validation"] = inf
            if inf["fp16_has_nan_or_inf"] or inf["fp32_has_nan_or_inf"]:
                ok = False
            if inf["fp16_output_shape"] != inf["fp32_output_shape"]:
                ok = False
            if inf["vocal_snr_db"] < args.min_snr_db:
                ok = False

    report["status"] = "PASS" if ok else "FAIL"
    print(json.dumps(report, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
