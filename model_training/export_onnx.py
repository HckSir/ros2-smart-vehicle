#!/usr/bin/env python3

import argparse
from pathlib import Path

try:
    from ultralytics import YOLO
except Exception as exc:  # pragma: no cover - depends on runtime environment
    YOLO = None
    ULTRALYTICS_IMPORT_ERROR = exc
else:
    ULTRALYTICS_IMPORT_ERROR = None


def parse_args():
    parser = argparse.ArgumentParser(description="导出 YOLOv8 ONNX 模型")
    parser.add_argument("--weights", required=True, help="best.pt 路径")
    parser.add_argument("--imgsz", type=int, default=640, help="输入尺寸")
    parser.add_argument("--output-dir", default=str(Path(__file__).resolve().parent / "data" / "exports"), help="导出目录")
    return parser.parse_args()


def export_onnx_model(*, weights_path: Path, imgsz: int, output_dir: Path) -> Path:
    if YOLO is None:
        raise SystemExit(f"未安装 ultralytics，无法导出 ONNX: {ULTRALYTICS_IMPORT_ERROR}")
    weights_path = weights_path.expanduser()
    output_dir = output_dir.expanduser()
    output_dir.mkdir(parents=True, exist_ok=True)

    model = YOLO(str(weights_path))
    export_path = model.export(format="onnx", imgsz=imgsz)
    export_path = Path(export_path)
    target_path = output_dir / "best.onnx"
    target_path.write_bytes(export_path.read_bytes())
    return target_path


def main():
    args = parse_args()
    target_path = export_onnx_model(
        weights_path=Path(args.weights),
        imgsz=args.imgsz,
        output_dir=Path(args.output_dir),
    )
    print(f"ONNX 导出完成: {target_path}")


if __name__ == "__main__":
    main()
