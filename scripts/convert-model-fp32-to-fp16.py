#!/usr/bin/env python3
"""
Development-time utility to convert an FP32 ONNX audio separation model to FP16
while preserving FP32 graph I/O (keep_io_types=True).

Strict safety guarantees:
- Never modifies or overwrites the source FP32 file.
- Refuses to overwrite an existing output path unless --force is explicitly passed.
- Computes SHA-256 hashes and writes a deterministic JSON metadata record.
- Fails safely if required conversion packages (onnx, onnxconverter_common) are absent
  or if the converted model fails ONNX Runtime load validation.
"""

import argparse
import datetime
import hashlib
import json
import os
import platform
import sys


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Convert an FP32 ONNX model to FP16 with FP32 I/O and provenance logging."
    )
    parser.add_argument("--input", required=True, help="Path to original FP32 .onnx file (read-only)")
    parser.add_argument("--output", required=True, help="Destination path for converted FP16 .onnx file")
    parser.add_argument("--metadata-out", help="Optional JSON path to record conversion metadata")
    parser.add_argument("--min-positive-val", type=float, default=1e-7, help="Subnormal clamp floor (default: 1e-7)")
    parser.add_argument("--max-finite-val", type=float, default=1e4, help="Overflow clamp ceiling (default: 1e4)")
    parser.add_argument("--keep-io-types", action="store_true", default=True, help="Keep graph input/output as FP32 (default: True)")
    parser.add_argument("--op-block-list", nargs="*", default=None, help="Optional ONNX op types to keep in FP32")
    parser.add_argument("--force", action="store_true", help="Allow overwriting an existing output file (never overwrites input)")
    args = parser.parse_args()

    in_path = os.path.abspath(args.input)
    out_path = os.path.abspath(args.output)

    if not os.path.isfile(in_path):
        print(f"ERROR: Input FP32 model not found: {in_path}", file=sys.stderr)
        return 2
    if in_path == out_path:
        print("ERROR: Output path must differ from input path; original FP32 model must be preserved.", file=sys.stderr)
        return 2
    if os.path.exists(out_path) and not args.force:
        print(f"ERROR: Output path already exists: {out_path} (pass --force to overwrite)", file=sys.stderr)
        return 2

    try:
        import onnx
        from onnxconverter_common import float16 as occ_fp16
    except ImportError as exc:
        print(
            "ERROR: Missing development-time conversion dependency.\n"
            f"Detail: {exc}\n"
            "Install in an isolated dev venv: pip install onnx onnxconverter-common onnxruntime",
            file=sys.stderr,
        )
        return 3

    in_size = os.path.getsize(in_path)
    in_sha256 = sha256_file(in_path)

    model_fp32 = onnx.load(in_path)
    onnx.checker.check_model(model_fp32)

    convert_kwargs = {
        "keep_io_types": bool(args.keep_io_types),
        "min_positive_val": float(args.min_positive_val),
        "max_finite_val": float(args.max_finite_val),
        "disable_shape_infer": False,
    }
    if args.op_block_list:
        convert_kwargs["op_block_list"] = list(args.op_block_list)

    try:
        model_fp16 = occ_fp16.convert_float_to_float16(model_fp32, **convert_kwargs)
    except Exception as exc:
        print(f"ERROR: FP32->FP16 conversion failed safely: {exc}", file=sys.stderr)
        return 4

    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    tmp_out = out_path + ".tmp"
    onnx.save(model_fp16, tmp_out)

    # Validate output with onnx.checker and onnxruntime if available
    try:
        onnx.checker.check_model(tmp_out)
        ort_ver = None
        try:
            import onnxruntime as ort
            ort_ver = ort.__version__
            ort.InferenceSession(tmp_out, providers=["CPUExecutionProvider"])
        except ImportError:
            pass
    except Exception as exc:
        if os.path.exists(tmp_out):
            os.unlink(tmp_out)
        print(f"ERROR: Converted FP16 model failed validation: {exc}", file=sys.stderr)
        return 5

    os.replace(tmp_out, out_path)
    out_size = os.path.getsize(out_path)
    out_sha256 = sha256_file(out_path)

    record = {
        "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "input_file": os.path.basename(in_path),
        "input_bytes": in_size,
        "input_sha256": in_sha256,
        "output_file": os.path.basename(out_path),
        "output_bytes": out_size,
        "output_sha256": out_sha256,
        "conversion_params": convert_kwargs,
        "environment": {
            "python": platform.python_version(),
            "platform": platform.platform(),
            "onnx": getattr(onnx, "__version__", "unknown"),
            "onnxconverter_common": getattr(__import__("onnxconverter_common"), "__version__", "unknown"),
            "onnxruntime": ort_ver,
        },
        "note": "Locally generated reduced-precision derivative. Redistribution remains governed by the upstream model license.",
    }

    if args.metadata_out:
        meta_path = os.path.abspath(args.metadata_out)
        os.makedirs(os.path.dirname(meta_path) or ".", exist_ok=True)
        with open(meta_path, "w", encoding="utf-8") as mf:
            json.dump(record, mf, indent=2)
            mf.write("\n")

    print(json.dumps(record, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
