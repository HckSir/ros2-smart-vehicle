#!/usr/bin/env python3

import argparse
import json
from collections import Counter
from pathlib import Path

try:
    from annotation_utils import (
        DEFAULT_SOURCE_ROOT,
        detect_source_layout,
        ensure_labels_for_json_source,
        iter_flat_annotation_files,
        iter_session_annotation_files,
        load_labels,
        parse_annotation,
    )
except ModuleNotFoundError:  # pragma: no cover - package import fallback
    from .annotation_utils import (
        DEFAULT_SOURCE_ROOT,
        detect_source_layout,
        ensure_labels_for_json_source,
        iter_flat_annotation_files,
        iter_session_annotation_files,
        load_labels,
        parse_annotation,
    )


DEFAULT_LABELS_PATH = Path(__file__).resolve().parent / "labels.txt"


def parse_args():
    parser = argparse.ArgumentParser(description="统计标注池中的各类别数量，支持 AnyLabeling JSON 与 YOLO TXT")
    parser.add_argument(
        "--source-root",
        default=str(DEFAULT_SOURCE_ROOT),
        help="标注数据根目录。默认统计 data/annotated/，也兼容旧 session 目录",
    )
    parser.add_argument(
        "--labels",
        default=str(DEFAULT_LABELS_PATH),
        help="统一类别表 labels.txt 路径",
    )
    parser.add_argument("--json", action="store_true", help="输出 JSON")
    return parser.parse_args()


def build_summary(source_root: Path, labels_path: Path) -> dict:
    if not source_root.exists():
        raise SystemExit(f"未找到标注目录: {source_root}")
    source_layout = detect_source_layout(source_root)
    if source_layout == "flat" and any(source_root.glob("*.json")):
        labels = ensure_labels_for_json_source(labels_path=labels_path, source_root=source_root)
    else:
        labels = load_labels(labels_path)
    if not labels:
        raise SystemExit(f"未找到或无法生成 labels.txt: {labels_path}")

    items = iter_flat_annotation_files(source_root) if source_layout == "flat" else iter_session_annotation_files(source_root)

    per_class_boxes: Counter = Counter()
    per_class_images: Counter = Counter()
    per_group_images: Counter = Counter()
    per_group_annotated: Counter = Counter()
    per_annotation_kind: Counter = Counter()
    totals = {
        "images_total": 0,
        "images_with_annotation_file": 0,
        "missing_annotation_files": 0,
        "empty_annotation_files": 0,
        "negative_sample_images": 0,
        "invalid_annotation_entries": 0,
        "boxes_total": 0,
    }

    for item in items:
        totals["images_total"] += 1
        per_group_images[item.group] += 1

        if item.annotation_path is None or item.annotation_kind is None:
            totals["missing_annotation_files"] += 1
            totals["negative_sample_images"] += 1
            continue

        totals["images_with_annotation_file"] += 1
        per_group_annotated[item.group] += 1
        per_annotation_kind[item.annotation_kind] += 1

        annotation = parse_annotation(item, labels)
        totals["invalid_annotation_entries"] += annotation.invalid_entries
        if not annotation.shapes:
            totals["empty_annotation_files"] += 1
            totals["negative_sample_images"] += 1
            continue

        totals["boxes_total"] += len(annotation.shapes)
        seen_labels = set()
        for shape in annotation.shapes:
            class_id = labels.index(shape.label)
            per_class_boxes[class_id] += 1
            seen_labels.add(class_id)
        for class_id in seen_labels:
            per_class_images[class_id] += 1

    return {
        "source_root": str(source_root),
        "source_layout": source_layout,
        "labels_path": str(labels_path),
        "labels": labels,
        "totals": totals,
        "annotation_kinds": dict(per_annotation_kind),
        "per_class": [
            {
                "class_id": class_id,
                "label": label,
                "boxes": per_class_boxes[class_id],
                "images": per_class_images[class_id],
            }
            for class_id, label in enumerate(labels)
        ],
        "per_group": [
            {
                "group": group,
                "images_total": per_group_images[group],
                "images_with_annotation_file": per_group_annotated[group],
            }
            for group in sorted(per_group_images)
        ],
    }


def print_text_summary(summary: dict) -> None:
    totals = summary["totals"]
    print(f"标注目录: {summary['source_root']}")
    print(f"布局模式: {summary['source_layout']}")
    print(f"类别表: {summary['labels_path']}")
    print("")
    print("总体统计：")
    print(f"- 图片总数: {totals['images_total']}")
    print(f"- 有标注文件图片数: {totals['images_with_annotation_file']}")
    print(f"- 缺失标注文件数: {totals['missing_annotation_files']}")
    print(f"- 空标注文件数: {totals['empty_annotation_files']}")
    print(f"- 负样本图片数: {totals['negative_sample_images']}")
    print(f"- 非法标注项数: {totals['invalid_annotation_entries']}")
    print(f"- 总标注框数: {totals['boxes_total']}")
    if summary["annotation_kinds"]:
        kinds = ", ".join(f"{kind}={count}" for kind, count in sorted(summary["annotation_kinds"].items()))
        print(f"- 标注类型分布: {kinds}")
    print("")
    print("各类别统计：")
    for item in summary["per_class"]:
        print(f"- [{item['class_id']}] {item['label']}: boxes={item['boxes']}, images={item['images']}")
    print("")
    print("分组统计：")
    for item in summary["per_group"]:
        print(f"- {item['group']}: images={item['images_total']}, annotated={item['images_with_annotation_file']}")


def main():
    args = parse_args()
    summary = build_summary(
        source_root=Path(args.source_root).expanduser(),
        labels_path=Path(args.labels).expanduser(),
    )
    if args.json:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return
    print_text_summary(summary)


if __name__ == "__main__":
    main()
