#!/usr/bin/env python3

import argparse
import json
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

try:
    from ultralytics import YOLO
except Exception:  # pragma: no cover - runtime optional for non-training commands
    YOLO = None

try:
    from annotation_utils import load_labels
    from export_onnx import export_onnx_model
    from prepare_dataset import build_dataset
except ModuleNotFoundError:  # pragma: no cover - package import fallback
    from .annotation_utils import load_labels
    from .export_onnx import export_onnx_model
    from .prepare_dataset import build_dataset


MODEL_TRAINING_ROOT = Path(__file__).resolve().parent
DEFAULT_SOURCE_ROOT = MODEL_TRAINING_ROOT / "data" / "annotated"
DEFAULT_DATASET_ROOT = MODEL_TRAINING_ROOT / "data" / "dataset"
DEFAULT_RUNS_ROOT = MODEL_TRAINING_ROOT / "data" / "runs"
DEFAULT_EXPORTS_ROOT = MODEL_TRAINING_ROOT / "data" / "exports"
DEFAULT_LABELS_PATH = MODEL_TRAINING_ROOT / "labels.txt"
DEFAULT_RUNTIME_MODEL_PATH = (
    MODEL_TRAINING_ROOT.parent
    / "ros2"
    / "src"
    / "vehicle_perception_yolov8"
    / "models"
    / "unified_perception.onnx"
)
DEFAULT_RUNTIME_LABELS_PATH = (
    MODEL_TRAINING_ROOT.parent
    / "ros2"
    / "src"
    / "vehicle_perception_yolov8"
    / "models"
    / "labels.txt"
)


def parse_args():
    parser = argparse.ArgumentParser(description="一键完成数据集切分、训练、ONNX 导出与运行时同步")
    parser.add_argument(
        "--source-root",
        default=str(DEFAULT_SOURCE_ROOT),
        help="标注数据根目录。默认直接读取 data/annotated/ 下混放的图片与同名 AnyLabeling JSON / YOLO TXT，也兼容旧 session 目录",
    )
    parser.add_argument("--dataset-root", default=str(DEFAULT_DATASET_ROOT), help="数据集输出目录")
    parser.add_argument("--project", default=str(DEFAULT_RUNS_ROOT), help="训练输出目录")
    parser.add_argument("--exports-root", default=str(DEFAULT_EXPORTS_ROOT), help="ONNX 导出目录")
    parser.add_argument("--labels", default=str(DEFAULT_LABELS_PATH), help="统一类别表 labels.txt 路径")
    parser.add_argument("--runtime-model-path", default=str(DEFAULT_RUNTIME_MODEL_PATH), help="运行时 ONNX 同步路径")
    parser.add_argument("--runtime-labels-path", default=str(DEFAULT_RUNTIME_LABELS_PATH), help="运行时 labels.txt 同步路径")
    parser.add_argument("--seed", type=int, default=42, help="随机种子")
    parser.add_argument("--train-ratio", type=float, default=0.8, help="训练集比例")
    parser.add_argument("--val-ratio", type=float, default=0.1, help="验证集比例")
    parser.add_argument("--test-ratio", type=float, default=0.1, help="测试集比例")
    parser.add_argument("--session-id", action="append", default=[], help="仅在旧 session 模式下训练指定 session，可重复传入")
    parser.add_argument("--model", default="yolov8n.pt", help="基础模型")
    parser.add_argument("--epochs", type=int, default=120, help="训练轮数")
    parser.add_argument("--imgsz", type=int, default=800, help="输入尺寸")
    parser.add_argument("--batch", type=int, default=12, help="batch size")
    parser.add_argument("--patience", type=int, default=40, help="早停 patience")
    parser.add_argument("--workers", type=int, default=8, help="数据加载 worker 数")
    parser.add_argument("--device", default="", help="训练 device，可留空自动选择")
    parser.add_argument("--lr0", type=float, default=0.0, help="初始学习率，0 表示使用默认值")
    parser.add_argument("--name", default="unified_perception", help="实验名前缀，脚本会自动追加时间戳")
    parser.add_argument("--skip-export", action="store_true", help="仅训练，不导出 ONNX")
    parser.add_argument("--sync-runtime", action="store_true", help="训练完成后同步 ONNX 与 labels.txt 到运行时目录")
    return parser.parse_args()


def timestamped_name(base_name: str) -> str:
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    return f"{base_name}_{timestamp}"


def build_train_command(args, *, dataset_root: Path, labels_path: Path, project_root: Path, run_name: str) -> list[str]:
    command = [
        sys.executable,
        str(MODEL_TRAINING_ROOT / "train_yolov8.py"),
        "--data",
        str(dataset_root),
        "--labels",
        str(labels_path),
        "--project",
        str(project_root),
        "--model",
        args.model,
        "--epochs",
        str(args.epochs),
        "--imgsz",
        str(args.imgsz),
        "--batch",
        str(args.batch),
        "--patience",
        str(args.patience),
        "--workers",
        str(args.workers),
        "--name",
        run_name,
    ]
    if args.device:
        command.extend(["--device", args.device])
    if args.lr0 > 0:
        command.extend(["--lr0", str(args.lr0)])
    return command


def run_training(command: list[str], *, project_root: Path, run_name: str) -> tuple[Path, Path]:
    print("开始训练：")
    print(" ".join(command))
    subprocess.run(command, check=True)

    run_dir = project_root / run_name
    best_weights = run_dir / "weights" / "best.pt"
    if best_weights.exists():
        return run_dir, best_weights

    candidates = sorted(
        project_root.glob(f"{run_name}*/weights/best.pt"),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    if not candidates:
        raise SystemExit(f"训练已结束，但未找到 best.pt，预期目录前缀: {run_name}")
    best_weights = candidates[0]
    return best_weights.parents[1], best_weights


def sync_runtime_files(*, onnx_path: Path, labels_path: Path, runtime_model_path: Path, runtime_labels_path: Path) -> None:
    runtime_model_path.parent.mkdir(parents=True, exist_ok=True)
    runtime_labels_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(onnx_path, runtime_model_path)
    shutil.copy2(labels_path, runtime_labels_path)


def write_summary(summary_path: Path, payload: dict) -> None:
    summary_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def evaluate_split(
    *,
    weights_path: Path,
    dataset_yaml: Path,
    split: str,
    imgsz: int,
    batch: int,
    device: str,
    project_root: Path,
    run_name: str,
) -> dict:
    if YOLO is None:
        raise SystemExit("未安装 ultralytics，无法执行训练后评估")
    model = YOLO(str(weights_path))
    metrics = model.val(
        data=str(dataset_yaml),
        split=split,
        imgsz=imgsz,
        batch=batch,
        device=device if device else None,
        plots=False,
        save_json=False,
        verbose=False,
        project=str(project_root),
        name=f"{run_name}_{split}_eval",
        exist_ok=True,
    )
    results = {}
    for key, value in metrics.results_dict.items():
        results[key] = float(value)
    box = getattr(metrics, "box", None)
    if box is not None and hasattr(box, "maps"):
        names = getattr(metrics, "names", {})
        per_class_map = {}
        for class_id, class_name in names.items():
            if class_id < len(box.maps):
                per_class_map[str(class_name)] = float(box.maps[class_id])
        results["per_class_map50_95"] = per_class_map
    return results


def main():
    args = parse_args()

    source_root = Path(args.source_root).expanduser()
    dataset_root = Path(args.dataset_root).expanduser()
    project_root = Path(args.project).expanduser()
    exports_root = Path(args.exports_root).expanduser()
    labels_path = Path(args.labels).expanduser()
    runtime_model_path = Path(args.runtime_model_path).expanduser()
    runtime_labels_path = Path(args.runtime_labels_path).expanduser()

    run_name = timestamped_name(args.name)

    manifest = build_dataset(
        source_root=source_root,
        output_root=dataset_root,
        seed=args.seed,
        train_ratio=args.train_ratio,
        val_ratio=args.val_ratio,
        test_ratio=args.test_ratio,
        session_ids=args.session_id,
        labels_path=labels_path,
    )
    labels = load_labels(labels_path)
    if not labels:
        raise SystemExit(f"未找到或无法生成 labels.txt: {labels_path}")

    train_command = build_train_command(
        args,
        dataset_root=dataset_root,
        labels_path=labels_path,
        project_root=project_root,
        run_name=run_name,
    )
    run_dir, best_weights = run_training(train_command, project_root=project_root, run_name=run_name)

    summary = {
        "run_name": run_name,
        "labels_path": str(labels_path),
        "labels_count": len(labels),
        "dataset_root": str(dataset_root),
        "dataset_yaml": str(dataset_root / "dataset.yaml"),
        "run_dir": str(run_dir),
        "best_weights": str(best_weights),
        "manifest": manifest,
    }
    dataset_yaml = dataset_root / "dataset.yaml"
    summary["evaluations"] = {
        "val": evaluate_split(
            weights_path=best_weights,
            dataset_yaml=dataset_yaml,
            split="val",
            imgsz=args.imgsz,
            batch=args.batch,
            device=args.device,
            project_root=project_root,
            run_name=run_name,
        ),
        "test": evaluate_split(
            weights_path=best_weights,
            dataset_yaml=dataset_yaml,
            split="test",
            imgsz=args.imgsz,
            batch=args.batch,
            device=args.device,
            project_root=project_root,
            run_name=run_name,
        ),
    }

    if not args.skip_export:
        export_dir = exports_root / run_name
        onnx_path = export_onnx_model(
            weights_path=best_weights,
            imgsz=args.imgsz,
            output_dir=export_dir,
        )
        summary["onnx_path"] = str(onnx_path)

        if args.sync_runtime:
            sync_runtime_files(
                onnx_path=onnx_path,
                labels_path=labels_path,
                runtime_model_path=runtime_model_path,
                runtime_labels_path=runtime_labels_path,
            )
            summary["runtime_model_path"] = str(runtime_model_path)
            summary["runtime_labels_path"] = str(runtime_labels_path)
    elif args.sync_runtime:
        raise SystemExit("--sync-runtime 依赖 ONNX 导出，请去掉 --skip-export 或取消 --sync-runtime")

    summary_path = run_dir / "pipeline_summary.json"
    write_summary(summary_path, summary)

    evaluation_json_path = run_dir / "evaluation_report.json"
    evaluation_md_path = run_dir / "evaluation_report.md"
    subprocess.run(
        [
            sys.executable,
            str(MODEL_TRAINING_ROOT / "evaluate_training.py"),
            "--run-dir",
            str(run_dir),
        ],
        check=True,
    )
    summary["evaluation_report_json"] = str(evaluation_json_path)
    summary["evaluation_report_md"] = str(evaluation_md_path)
    write_summary(summary_path, summary)

    print("")
    print("训练流水线完成")
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
