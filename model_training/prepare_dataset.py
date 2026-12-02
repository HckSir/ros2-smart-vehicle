#!/usr/bin/env python3

import argparse
import json
import random
import shutil
from pathlib import Path

try:
    from annotation_utils import (
        DEFAULT_SOURCE_ROOT,
        build_yolo_lines,
        detect_source_layout,
        ensure_labels_for_json_source,
        extract_capture_datetime,
        iter_flat_annotation_files,
        iter_session_annotation_files,
        load_labels,
        parse_annotation,
    )
except ModuleNotFoundError:  # pragma: no cover - package import fallback
    from .annotation_utils import (
        DEFAULT_SOURCE_ROOT,
        build_yolo_lines,
        detect_source_layout,
        ensure_labels_for_json_source,
        extract_capture_datetime,
        iter_flat_annotation_files,
        iter_session_annotation_files,
        load_labels,
        parse_annotation,
    )


def parse_args():
    parser = argparse.ArgumentParser(description="切分 YOLOv8 数据集，支持扁平标注池与旧 session 目录")
    parser.add_argument(
        "--source-root",
        default=str(DEFAULT_SOURCE_ROOT),
        help="标注数据根目录。默认支持扁平目录：同目录混放图片与同名 .txt；也兼容旧的 <session>/images + labels",
    )
    parser.add_argument(
        "--output-root",
        default=str(Path(__file__).resolve().parent / "data" / "dataset"),
        help="输出数据集根目录",
    )
    parser.add_argument("--seed", type=int, default=42, help="随机种子")
    parser.add_argument("--train-ratio", type=float, default=0.8, help="训练集比例")
    parser.add_argument("--val-ratio", type=float, default=0.1, help="验证集比例")
    parser.add_argument("--test-ratio", type=float, default=0.1, help="测试集比例")
    parser.add_argument(
        "--session-id",
        action="append",
        default=[],
        help="仅在旧 session 模式下导出指定 session，可重复传入多个 --session-id",
    )
    return parser.parse_args()


def ensure_dirs(root: Path):
    for split in ("train", "val", "test"):
        (root / "images" / split).mkdir(parents=True, exist_ok=True)
        (root / "labels" / split).mkdir(parents=True, exist_ok=True)


def reset_output_root(root: Path):
    if root.exists():
        shutil.rmtree(root)
    root.mkdir(parents=True, exist_ok=True)
    ensure_dirs(root)


def validate_ratios(train_ratio: float, val_ratio: float, test_ratio: float) -> tuple[float, float, float]:
    total = train_ratio + val_ratio + test_ratio
    if train_ratio <= 0 or val_ratio <= 0 or test_ratio < 0 or total <= 0:
        raise SystemExit("train/val 比例必须大于 0，test 比例不能小于 0")
    return train_ratio / total, val_ratio / total, test_ratio / total


def collect_sessions(source_root: Path, session_ids: list[str] | None = None) -> list[str]:
    requested = set(session_ids or [])
    sessions = [
        path.name for path in sorted(source_root.iterdir())
        if path.is_dir() and (path / "images").is_dir() and (path / "labels").is_dir()
    ]
    if requested:
        sessions = [name for name in sessions if name in requested]
    return sessions


def _allocate_counts(total: int, train_ratio: float, val_ratio: float, test_ratio: float) -> dict[str, int]:
    if total <= 0:
        return {"train": 0, "val": 0, "test": 0}
    weighted = {"train": train_ratio, "val": val_ratio, "test": test_ratio}
    counts = {split: int(total * ratio) for split, ratio in weighted.items()}
    counts["train"] = max(1, counts["train"])
    counts["val"] = max(1, counts["val"]) if total >= 2 else 0
    allocated = counts["train"] + counts["val"] + counts["test"]
    if allocated > total:
        overflow = allocated - total
        for split in ("test", "train", "val"):
            reducible = counts[split] - (1 if split in {"train", "val"} and total >= 2 else 0)
            if split == "val" and total < 2:
                reducible = counts[split]
            if reducible <= 0:
                continue
            delta = min(overflow, reducible)
            counts[split] -= delta
            overflow -= delta
            if overflow == 0:
                break
    while counts["train"] + counts["val"] + counts["test"] < total:
        for split in ("train", "val", "test"):
            counts[split] += 1
            if counts["train"] + counts["val"] + counts["test"] == total:
                break
    return counts


def split_sessions(sessions: list[str], seed: int, train_ratio: float, val_ratio: float, test_ratio: float):
    shuffled = list(sessions)
    random.Random(seed).shuffle(shuffled)
    counts = _allocate_counts(len(shuffled), train_ratio, val_ratio, test_ratio)
    train_end = counts["train"]
    val_end = train_end + counts["val"]
    grouped = {
        "train": shuffled[:train_end],
        "val": shuffled[train_end:val_end],
        "test": shuffled[val_end: val_end + counts["test"]],
    }
    can_use_session_split = bool(grouped["train"]) and bool(grouped["val"]) and len(shuffled) >= 3
    return grouped, can_use_session_split


def split_frames(frame_items: list[dict], seed: int, train_ratio: float, val_ratio: float, test_ratio: float):
    shuffled = list(frame_items)
    random.Random(seed).shuffle(shuffled)
    counts = _allocate_counts(len(shuffled), train_ratio, val_ratio, test_ratio)
    train_end = counts["train"]
    val_end = train_end + counts["val"]
    grouped = {
        "train": shuffled[:train_end],
        "val": shuffled[train_end:val_end],
        "test": shuffled[val_end: val_end + counts["test"]],
    }
    if not grouped["val"] and grouped["train"]:
        grouped["val"] = [grouped["train"][0]]
    if not grouped["train"] and grouped["val"]:
        grouped["train"] = [grouped["val"][0]]
    return grouped


def split_time_segments(
    frame_items: list[dict],
    seed: int,
    train_ratio: float,
    val_ratio: float,
    test_ratio: float,
    labels: list[str],
    *,
    segment_span_seconds: int = 15,
):
    segments: dict[str, list] = {}
    for item in sorted(
        frame_items,
        key=lambda value: (
            extract_capture_datetime(value.image_path).timestamp()
            if extract_capture_datetime(value.image_path) is not None
            else -1.0,
            value.image_path.name,
        ),
    ):
        capture_at = extract_capture_datetime(item.image_path)
        if capture_at is None:
            segment_key = f"unknown::{item.image_path.stem}"
        else:
            segment_start = int(capture_at.timestamp()) // segment_span_seconds
            segment_key = f"{capture_at.strftime('%Y%m%d')}_{segment_start}"
        segments.setdefault(segment_key, []).append(item)

    segment_infos = []
    for segment_key, items in segments.items():
        negative_count = 0
        for item in items:
            annotation = parse_annotation(item, labels)
            if not annotation.shapes:
                negative_count += 1
        segment_infos.append(
            {
                "key": segment_key,
                "items": items,
                "size": len(items),
                "negative_count": negative_count,
            }
        )

    randomizer = random.Random(seed)
    negative_segments = [info for info in segment_infos if info["negative_count"] > 0]
    non_negative_segments = [info for info in segment_infos if info["negative_count"] == 0]
    randomizer.shuffle(negative_segments)
    randomizer.shuffle(non_negative_segments)
    target_counts = _allocate_counts(len(frame_items), train_ratio, val_ratio, test_ratio)
    grouped: dict[str, list] = {"train": [], "val": [], "test": []}
    current_counts = {"train": 0, "val": 0, "test": 0}
    current_negative_counts = {"train": 0, "val": 0, "test": 0}

    def assign_segment(split: str, info: dict) -> None:
        grouped[split].extend(info["items"])
        current_counts[split] += info["size"]
        current_negative_counts[split] += info["negative_count"]

    # Seed validation/test with negative segments when possible so later评估能覆盖无目标场景。
    if sum(info["negative_count"] for info in negative_segments) >= 2:
        for split in ("val", "test"):
            if not negative_segments or target_counts[split] <= 0:
                continue
            best_index = min(
                range(len(negative_segments)),
                key=lambda index: (negative_segments[index]["size"], negative_segments[index]["negative_count"]),
            )
            info = negative_segments.pop(best_index)
            assign_segment(split, info)

    randomized_segments = negative_segments + non_negative_segments
    randomizer.shuffle(randomized_segments)

    for info in randomized_segments:
        preferred_splits = sorted(
            ("train", "val", "test"),
            key=lambda split: (
                1 if info["negative_count"] > 0 and split in {"val", "test"} and current_negative_counts[split] == 0 else 0,
                target_counts[split] - current_counts[split],
                -target_counts[split],
            ),
            reverse=True,
        )
        best_split = preferred_splits[0]
        assign_segment(best_split, info)

    if not grouped["val"] and grouped["train"]:
        grouped["val"] = [grouped["train"][0]]
        grouped["train"] = grouped["train"][1:]
    if not grouped["train"] and grouped["val"]:
        grouped["train"] = [grouped["val"][0]]
        grouped["val"] = grouped["val"][1:]
    return grouped, len(segment_infos)


def copy_items(grouped_items: dict[str, list], output_root: Path, labels: list[str]) -> dict[str, int]:
    counts = {"train": 0, "val": 0, "test": 0}
    for split, items in grouped_items.items():
        for item in items:
            session_id = item.group
            image_path = item.image_path
            prefix = f"{session_id}_" if session_id else ""
            target_image = output_root / "images" / split / f"{prefix}{image_path.name}"
            target_label = output_root / "labels" / split / f"{prefix}{image_path.stem}.txt"
            shutil.copy2(image_path, target_image)
            annotation = parse_annotation(item, labels)
            target_label.write_text("\n".join(build_yolo_lines(annotation.shapes, labels)) + ("\n" if annotation.shapes else ""), encoding="utf-8")
            counts[split] += 1
    return counts


def build_dataset(
    *,
    source_root: Path,
    output_root: Path,
    seed: int,
    train_ratio: float,
    val_ratio: float,
    test_ratio: float,
    session_ids: list[str] | None = None,
    labels_path: Path | None = None,
):
    train_ratio, val_ratio, test_ratio = validate_ratios(train_ratio, val_ratio, test_ratio)
    source_root = source_root.expanduser()
    output_root = output_root.expanduser()
    if not source_root.exists():
        raise SystemExit(f"未找到标注目录: {source_root}")
    source_layout = detect_source_layout(source_root)
    labels_path = (labels_path or Path(__file__).resolve().parent / "labels.txt").expanduser()
    if source_layout == "flat" and any(source_root.glob("*.json")):
        labels = ensure_labels_for_json_source(labels_path=labels_path, source_root=source_root)
    else:
        labels = load_labels(labels_path)
    if not labels:
        raise SystemExit(f"未找到或无法生成 labels.txt: {labels_path}")
    reset_output_root(output_root)
    manifest = {
        "strategy": "frame",
        "source_layout": "",
        "labels_path": str(labels_path),
        "labels_count": len(labels),
        "seed": seed,
        "ratios": {
            "train": train_ratio,
            "val": val_ratio,
            "test": test_ratio,
        },
        "sessions": {},
        "counts": {},
        "negative_samples": {
            "missing_annotation_files": 0,
            "empty_annotation_files": 0,
        },
    }
    manifest["source_layout"] = source_layout

    if source_layout == "flat":
        if session_ids:
            raise SystemExit("扁平目录模式下不支持 --session-id，请直接在 source-root 中保留需要训练的图片和标签")
        frame_items = iter_flat_annotation_files(source_root)
        if not frame_items:
            raise SystemExit("未找到可用于训练的图像/标签对")
        grouped_items, segment_count = split_time_segments(
            frame_items,
            seed,
            train_ratio,
            val_ratio,
            test_ratio,
            labels,
        )
        manifest["strategy"] = "flat_time_segment"
        manifest["time_segment_seconds"] = 15
        manifest["time_segments_total"] = segment_count
        manifest["sessions"] = {"selected": [source_root.name]}
        manifest["counts"] = copy_items(grouped_items, output_root, labels)
    else:
        sessions = collect_sessions(source_root, session_ids=session_ids)
        if not sessions:
            raise SystemExit(f"未找到可切分的会话目录: {source_root}")

        session_grouped, can_use_session_split = split_sessions(
            sessions,
            seed,
            train_ratio,
            val_ratio,
            test_ratio,
        )

        session_items = {
            session_name: [
                item for item in iter_session_annotation_files(source_root)
                if item.group == session_name
            ]
            for session_name in sessions
        }

        if can_use_session_split:
            manifest["strategy"] = "session"
            grouped_items = {}
            for split, split_sessions_list in session_grouped.items():
                manifest["sessions"][split] = list(split_sessions_list)
                grouped_items[split] = []
                for session_name in split_sessions_list:
                    grouped_items[split].extend(session_items[session_name])
            manifest["counts"] = copy_items(grouped_items, output_root, labels)
        else:
            manifest["sessions"] = {"selected": sessions}
            frame_items = []
            for session_name in sessions:
                frame_items.extend(session_items[session_name])
            if not frame_items:
                raise SystemExit("未找到可用于训练的图像/标签对")
            grouped_items = split_frames(frame_items, seed, train_ratio, val_ratio, test_ratio)
            manifest["counts"] = copy_items(grouped_items, output_root, labels)

    missing_annotations = 0
    empty_annotations = 0
    items = iter_flat_annotation_files(source_root) if source_layout == "flat" else iter_session_annotation_files(source_root)
    for item in items:
        if item.annotation_path is None:
            missing_annotations += 1
            continue
        annotation = parse_annotation(item, labels)
        if not annotation.shapes:
            empty_annotations += 1
    manifest["negative_samples"] = {
        "missing_annotation_files": missing_annotations,
        "empty_annotation_files": empty_annotations,
    }
    manifest["negative_samples_per_split"] = {
        split: sum(
            1
            for label_file in (output_root / "labels" / split).glob("*.txt")
            if not label_file.read_text(encoding="utf-8").strip()
        )
        for split in ("train", "val", "test")
    }

    (output_root / "session_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return manifest


def main():
    args = parse_args()
    manifest = build_dataset(
        source_root=Path(args.source_root),
        output_root=Path(args.output_root),
        seed=args.seed,
        train_ratio=args.train_ratio,
        val_ratio=args.val_ratio,
        test_ratio=args.test_ratio,
        session_ids=args.session_id,
        labels_path=Path(__file__).resolve().parent / "labels.txt",
    )
    print(f"数据集已写入: {Path(args.output_root).expanduser()}")
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
