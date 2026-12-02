#!/usr/bin/env python3

import argparse
from pathlib import Path

import yaml

try:
    from ultralytics import YOLO
except Exception as exc:  # pragma: no cover - depends on runtime environment
    raise SystemExit(f"未安装 ultralytics，无法训练: {exc}") from exc


def parse_args():
    parser = argparse.ArgumentParser(description="训练统一交通标志与红绿灯 YOLOv8 模型")
    parser.add_argument("--data", default=str(Path(__file__).resolve().parent / "data" / "dataset"), help="数据集根目录")
    parser.add_argument("--labels", default="", help="类别表 labels.txt 路径")
    parser.add_argument("--project", default=str(Path(__file__).resolve().parent / "data" / "runs"), help="训练输出目录")
    parser.add_argument("--model", default="yolov8n.pt", help="基础模型")
    parser.add_argument("--epochs", type=int, default=120, help="训练轮数")
    parser.add_argument("--imgsz", type=int, default=800, help="输入尺寸")
    parser.add_argument("--batch", type=int, default=12, help="batch size")
    parser.add_argument("--patience", type=int, default=40, help="早停 patience")
    parser.add_argument("--workers", type=int, default=8, help="数据加载 worker 数")
    parser.add_argument("--device", default="", help="训练 device，可留空自动选择")
    parser.add_argument("--lr0", type=float, default=0.0, help="初始学习率，0 表示使用默认值")
    parser.add_argument("--name", default="unified_perception_v1", help="实验名")
    return parser.parse_args()


def build_dataset_yaml(dataset_root: Path, labels_path: Path) -> Path:
    if not labels_path.exists():
        raise SystemExit(f"未找到 labels.txt: {labels_path}")

    labels = [
        line.strip()
        for line in labels_path.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]
    yaml_path = dataset_root / "dataset.yaml"
    yaml_content = {
        "path": str(dataset_root),
        "train": "images/train",
        "val": "images/val",
        "test": "images/test",
        "names": {index: label for index, label in enumerate(labels)},
    }
    yaml_path.write_text(
        yaml.safe_dump(yaml_content, allow_unicode=True, sort_keys=False),
        encoding="utf-8",
    )
    return yaml_path


def main():
    args = parse_args()
    dataset_root = Path(args.data).expanduser()
    labels_path = (
        Path(args.labels).expanduser()
        if args.labels
        else Path(__file__).resolve().parent / "labels.txt"
    )
    dataset_yaml = build_dataset_yaml(dataset_root, labels_path)

    model = YOLO(args.model)
    train_kwargs = {
        "data": str(dataset_yaml),
        "project": str(Path(args.project).expanduser()),
        "name": args.name,
        "epochs": args.epochs,
        "imgsz": args.imgsz,
        "batch": args.batch,
        "patience": args.patience,
        "workers": args.workers,
    }
    if args.device:
        train_kwargs["device"] = args.device
    if args.lr0 > 0:
        train_kwargs["lr0"] = args.lr0
    model.train(**train_kwargs)
    print(f"训练完成，数据配置: {dataset_yaml}")


if __name__ == "__main__":
    main()
